import { existsSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Collection } from '../src/museum/collection'
import { arrange, hit, WIDE, type Layout } from '../src/museum/layout'
import { example, explain, findings } from '../src/museum/explain'
import { change, ending, trial } from '../src/museum/story'
import { dub } from '../src/museum/nicknames'
import { Sim } from '../src/sim/sim'

const dir = new URL('../public/collection/', import.meta.url)
const raw = (f: string) => new Uint8Array(gunzipSync(readFileSync(new URL(f, dir)))).buffer as ArrayBuffer
let col: Collection, l: Layout
beforeAll(() => { col = dub(JSON.parse(readFileSync(new URL('collection.json', dir), 'utf8'))); l = arrange(col) })

describe('the collection', () => {
  it('has a parent on show for every species that had one', () => {
    const ids = new Set(col.species.map((s) => s.id))
    for (const s of col.species) if (s.parent) expect(ids.has(s.parent), s.name).toBe(true)
  })
  it('names every species differently', () => expect(new Set(col.species.map((s) => s.name)).size).toBe(col.species.length))
  it('never topped the world up with outsiders: only the two founding kinds have no parent', () => expect(col.species.filter((s) => !s.parent).length).toBe(2))
  it('keeps every row in step', () => {
    for (const k of ['warm', 'dust', 'plants', 'generation', 'population'] as const) expect(col[k].length).toBe(col.rows)
    for (const s of col.species) { expect(Math.max(...s.counts)).toBe(s.peak); expect(s.from + s.counts.length).toBeLessThanOrEqual(col.rows); if (s.died < 0) expect(s.from + s.counts.length).toBe(col.rows) }
  })
  it('counts the same animals by species as in all', () => {
    // Small species left out of the museum account for the difference.
    const last = col.species.filter((s) => s.died < 0).reduce((a, s) => a + s.counts.at(-1)!, 0)
    expect(last).toBeLessThanOrEqual(col.population.at(-1)!)
    expect(last).toBeGreaterThan(col.population.at(-1)! * 0.9)
  })
  it('tells a story for everyone', () => { for (const s of col.species) { expect(ending(s, col).length).toBeGreaterThan(20); expect(change(s, col.species.find((q) => q.id === s.parent)).length).toBeGreaterThan(20) } })
})

describe('the explanation', () => {
  it('says what the record says', () => {
    const f = findings(col)
    expect([f.kinds, f.gone]).toEqual([32, 16]); expect(f.shares.reduce((a, b) => a + b)).toBeCloseTo(1)
    // The same figures the README and the page about how it was made give.
    expect([f.extinct, f.living, f.best.latin, f.bestLeft]).toEqual([49, 126, 'Kaleceras magnus', 632])
    expect(f.shares[2]).toBeGreaterThan(f.shares[1] * 5)
  })
  it('draws a fossil that really died out, from a parent on show', () => { const p = example(l.places); expect(p.s.died).toBeGreaterThan(0); expect(l.byId.has(p.s.parent)).toBe(true); expect(explain(col, p, l.byId.get(p.s.parent)!.s, 'red', 'red')).not.toMatch(/NaN|undefined/) })
  it('judges each release against the recorded tries', () => {
    const say = (n: string) => trial(col.species.find((s) => s.latin === n)!, 126)
    expect(say('Kaleceras magnus')).toMatch(/better than most/); expect(say('Pholedon glacialis')).toMatch(/shrinks/); expect(say('Pholedon torridus')).toMatch(/as well as most/)
  })
})

describe('the cliff', () => {
  it('fits everyone without two living things touching', () => {
    for (const a of l.places) {
      expect(a.x - Math.max(...a.half)).toBeGreaterThan(0); expect(a.x + Math.max(...a.half)).toBeLessThan(WIDE)
      for (const b of l.places) {
        if (a.s.id >= b.s.id) continue
        for (let r = Math.max(a.s.from, b.s.from); r < Math.min(a.s.from + a.half.length, b.s.from + b.half.length); r++) {
          if (Math.abs(a.x - b.x) < a.half[r - a.s.from] + b.half[r - b.s.from]) throw new Error(`${a.s.name} and ${b.s.name} touch at row ${r}`)
        }
      }
    }
  })
  it('finds every fossil at its widest point', () => { for (const p of l.places) expect(hit(l, p.x, p.top, 4)).toBe(p.s.id) })
})

describe('the saved worlds', () => {
  it('wake up as the same worlds: 500 ticks on, every animal matches the fingerprint the original run had at that moment', () => {
    for (const w of [col.worlds[0], col.worlds.at(-1)!]) {
      expect(existsSync(new URL(w.file, dir))).toBe(true)
      const sim = Sim.load(raw(w.file))
      expect(sim.tick).toBe(w.tick)
      for (let i = 0; i < 500; i++) sim.step()
      expect(sim.print()).toBe(w.print)
    }
  }, 60000)
  it('hold every species the museum says they do', () => {
    const by = new Map<number, ArrayBuffer>()
    for (const s of col.species) {
      if (s.world < 0) continue
      if (!by.has(s.world)) by.set(s.world, raw(col.worlds[s.world].file))
      expect(Sim.stock(by.get(s.world)!, s.id, 60).n, s.name).toBeGreaterThanOrEqual(5)
    }
  })
})
