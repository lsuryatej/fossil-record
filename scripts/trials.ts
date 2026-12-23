// Would they survive today? Releases species into the last recorded age.
//   npx tsx scripts/trials.ts [landings=8] [minutes=10] [graft] [name...]
// `graft` first gives every grazer there the danger senses of the first saved world. Names limit it to some species.
// Runs itself across several processes, then writes the counts into the collection.
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import type { Collection } from '../src/museum/collection'
import { stockFrom } from '../src/museum/collection'
import { mean } from '../src/museum/story'
import { odds } from '../src/museum/odds'
import { average, fear, graft } from '../src/museum/fear'
import { land } from '../src/museum/trial'
import { DT } from '../src/sim/constants'
import { Sim } from '../src/sim/sim'

const [landings = '8', minutes = '10', ...rest] = process.argv.slice(2), part = process.env.PART, grafted = rest[0] === 'graft', names = grafted ? rest.slice(1) : rest
const dir = new URL('../public/collection/', import.meta.url), WORKERS = 8, COUNT = 60
const col: Collection = JSON.parse(readFileSync(new URL('collection.json', dir), 'utf8'))
const jobs = col.species.filter((s) => s.world >= 0 && (!names.length || names.includes(s.name))).flatMap((s) => Array.from({ length: +landings }, (_, k) => ({ s, k })))

if (part !== undefined) {
  const cache = new Map<number, ArrayBuffer>()
  const world = (k: number) => { if (!cache.has(k)) cache.set(k, new Uint8Array(gunzipSync(readFileSync(new URL(col.worlds[k].file, dir)))).buffer); return cache.get(k)! }
  const wiring = grafted ? average(Sim.load(world(0)).eco) : undefined
  for (let i = +part; i < jobs.length; i += WORKERS) {
    const { s, k } = jobs[i]
    const r = land(world(stockFrom(col, s)), s.id, world(col.worlds.length - 1), COUNT, Math.round((+minutes * 60) / DT), k, { wiring })
    console.log(JSON.stringify([s.id, k, r.left, r.stock]))
  }
} else {
  const rows: [number, number, number, number][] = []
  await Promise.all(Array.from({ length: WORKERS }, (_, w) => new Promise<void>((done, fail) => {
    const p = spawn('npx', ['tsx', new URL(import.meta.url).pathname, ...process.argv.slice(2)], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, PART: String(w) } })
    let text = ''
    p.stdout.on('data', (d) => (text += d))
    p.on('close', (c) => { if (c) return fail(new Error(`worker ${w} failed`)); rows.push(...text.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))); done() })
  })))
  const now: Collection = JSON.parse(readFileSync(new URL('collection.json', dir), 'utf8'))
  for (const s of now.species) {
    const got = rows.filter((r) => r[0] === s.id).sort((a, b) => a[1] - b[1]), mine = got.map((r) => r[2])
    if (!mine.length) continue
    if (grafted) s.graft = mine; else { s.trial = mine; s.stock = got[0][3] }
    console.log(`${s.name.padEnd(28)} ${s.died < 0 ? 'alive  ' : 'extinct'} born ${(s.born / 60).toFixed(0).padStart(3)} min  ${mine.join(' ')}`)
  }
  const load = (k: number) => Sim.load(new Uint8Array(gunzipSync(readFileSync(new URL(now.worlds[k].file, dir)))).buffer).eco
  if (grafted) { const e = load(now.worlds.length - 1), before = fear(e); graft(e, average(load(0))); now.graftFear = [before, fear(e)].map((v) => Math.round(v * 1000) / 1000) as [number, number] }
  const of = (dead: boolean) => now.species.filter((s) => s.trial && s.died >= 0 === dead).map((s) => mean(s.trial!))
  now.odds = odds(of(true), of(false)); console.log(now.odds, now.graftFear)
  writeFileSync(new URL('collection.json', dir), JSON.stringify(now))
}
