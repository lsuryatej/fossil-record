// Runs one world from its first day and writes the museum's collection: npx tsx scripts/dig.ts seed minutes
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import type { Collection, Specimen } from '../src/museum/collection'
import { fear } from '../src/museum/fear'
import { nameAll } from '../src/museum/naming'
import { dustAt, warmAt } from '../src/sim/climate'
import { DT } from '../src/sim/constants'
import { P } from '../src/sim/params'
import { Sim, START_TIME } from '../src/sim/sim'

const [seed = 'basalt', minutes = '240'] = process.argv.slice(2)
const CAP = 5000, STEP = 20, KEEP = 40 // smallest peak that earns a place in the collection
const SAVE = 3000 // ticks between candidate worlds
const out = new URL('../public/collection/', import.meta.url)
mkdirSync(out, { recursive: true })

const sim = new Sim(seed, CAP), eco = sim.eco
const ticks = Math.round((+minutes * 60) / DT), every = STEP / DT
const col: Collection = { seed, cap: CAP, step: STEP, rows: 0, warm: [], dust: [], plants: [], generation: [], population: [], hunters: [], fear: [], impacts: [], species: [], worlds: [] }
const at = new Map<number, Specimen>()
const worlds: { tick: number; print: string; bytes: Uint8Array; counts: Map<number, number> }[] = []
const r3 = (v: number) => Math.round(v * 1000) / 1000

for (let t = 0; t <= ticks; t++) {
  if (t) sim.step()
  if (t % 100 === 0) eco.events.length = 0
  if (t % every === 0) {
    let plants = 0, land = 0, gen = 0, hunters = 0
    const w = sim.world
    for (let c = 0; c < w.grid.count; c++) if (w.land[c]) { plants += eco.plant[c] * w.grid.area[c]; land += w.grid.area[c] }
    for (let i = 0; i < eco.hi; i++) if (eco.alive[i]) { gen += eco.gen[i]; if (eco.diet[i] > P.PRED_DIET) hunters++ }
    col.warm.push(r3(warmAt(sim.seed, sim.time))); col.dust.push(r3(dustAt(sim.impacts, sim.time))); col.plants.push(r3(plants / land))
    col.generation.push(Math.round((gen / Math.max(eco.count, 1)) * 10) / 10); col.population.push(eco.count); col.hunters.push(hunters); col.fear.push(r3(fear(eco)))
    for (const s of eco.book.list) {
      if (s.extinct >= 0 && at.has(s.id) && at.get(s.id)!.died >= 0) continue
      let q = at.get(s.id)
      if (!q) at.set(s.id, (q = { id: s.id, parent: s.parent, name: '', born: r3(s.born), died: -1, peak: 0, from: col.rows, counts: [], size: 0, speed: 0, sense: 0, diet: 0, therm: 0, hue: r3(s.hue), ends: [0, 0, 0, 0], kids: 0, world: -1 }))
      q.counts.push(s.count)
      q.died = s.extinct < 0 ? -1 : r3(s.extinct)
      if (s.count >= q.peak) { q.peak = s.count; q.size = r3(s.size); q.speed = r3(s.speed); q.sense = r3(s.sense); q.diet = r3(s.diet); q.therm = r3(s.therm) }
    }
    col.rows++
  }
  // A fingerprint of this very run, 500 ticks after each save, for resumed worlds to match.
  if (t > 500 && (t - 500) % SAVE === 0) worlds.at(-1)!.print = sim.print()
  if (t && t % SAVE === 0) worlds.push({ tick: t, print: '', bytes: new Uint8Array(sim.save()), counts: new Map(eco.book.list.filter((s) => s.count > 0).map((s) => [s.id, s.count])) })
  if (t % 18000 === 0) console.log(`${(t * DT) / 60} min, ${eco.count} alive, ${eco.book.list.filter((s) => s.extinct < 0).length} species of ${eco.book.list.length}`)
}
const finish = { time: sim.time, ends: new Map([...eco.ends].map(([k, v]) => [k, [...v] as typeof v])) }
const end = worlds.at(-1)!
for (let t = ticks; !end.print; t++) { if (t === end.tick + 500) end.print = sim.print(); else sim.step() }
for (const [id, e] of finish.ends) at.get(id)!.ends = e
const names = nameAll([...at.values()].map((s) => ({ ...s, extinct: s.died, count: 0 })))
for (const s of at.values()) s.name = names.get(s.id)!

// Small species that never led anywhere stay out, but any ancestor of an exhibit goes in so the tree has no gaps.
const keep = new Set<number>()
for (const s of at.values()) if (s.peak >= KEEP) for (let q: Specimen | undefined = s; q && !keep.has(q.id); q = at.get(q.parent)) keep.add(q.id)
col.species = [...at.values()].filter((s) => keep.has(s.id))
for (const s of col.species) s.kids = col.species.filter((q) => q.parent === s.id).length
col.impacts = sim.impacts.filter((i) => i.time < finish.time).map((i) => ({ time: r3(i.time), size: r3(i.size) }))

// As few saved worlds as will show every species in decent numbers. The last one is always kept: it is the present.
const good = (w: (typeof worlds)[number], s: Specimen) => (w.counts.get(s.id) ?? 0) >= Math.max(8, Math.min(60, s.peak * 0.5))
const chosen = [worlds.at(-1)!]
let missing = col.species.filter((s) => !good(chosen[0], s))
for (;;) {
  const best = worlds.map((w) => ({ w, n: missing.filter((s) => good(w, s)).length })).sort((a, b) => b.n - a.n)[0]
  if (!best.n) break
  chosen.push(best.w); missing = missing.filter((s) => !good(best.w, s))
}
chosen.sort((a, b) => a.tick - b.tick)
for (const s of col.species) {
  let top = 0
  chosen.forEach((w, k) => { const n = w.counts.get(s.id) ?? 0; if (n > top && n >= 5) { top = n; s.world = k } })
}
const old: Collection | null = existsSync(new URL('collection.json', out)) ? JSON.parse(readFileSync(new URL('collection.json', out), 'utf8')) : null
for (const f of readdirSync(out)) if (/^world-\d+\.bin$/.test(f)) rmSync(new URL(f, out)) // from an earlier dig
let size = 0
chosen.forEach((w, k) => {
  const again = Sim.load(w.bytes.slice().buffer)
  for (let i = 0; i < 500; i++) again.step()
  if (again.print() !== w.print) throw new Error(`World ${k} does not resume as it was`)
  const gz = gzipSync(w.bytes, { level: 9 }), file = `world-${k}.bin`
  size += gz.length
  writeFileSync(new URL(file, out), gz)
  col.worlds.push({ time: r3(START_TIME + w.tick * DT), tick: w.tick, file, print: w.print })
})
// The same dig again gives the same worlds, so survival trials already run still hold.
if (old && old.worlds.map((w) => w.print).join() === col.worlds.map((w) => w.print).join()) {
  console.log('Same fingerprints as the last dig')
  col.invader = old.invader; col.odds = old.odds; col.graftFear = old.graftFear
  for (const s of col.species) { const q = old.species.find((q) => q.id === s.id); if (q?.trial) s.trial = q.trial; if (q?.graft) s.graft = q.graft; if (q?.stock) s.stock = q.stock }
}
writeFileSync(new URL('collection.json', out), JSON.stringify(col))
console.log(`${col.species.length} species kept of ${at.size}, ${col.species.filter((s) => s.died >= 0).length} extinct, ${col.species.filter((s) => s.world < 0).length} without a world, ${chosen.length} worlds, ${(size / 1e6).toFixed(1)} MB`)
