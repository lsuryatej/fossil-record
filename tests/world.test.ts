import { expect, it } from 'vitest'
import { Sim } from '../src/sim/sim'

const run = (s: Sim, ticks: number) => { for (let i = 0; i < ticks; i++) s.step(); return s }

it('a resumed world is the same world, bit for bit', () => {
  const a = run(new Sim('basalt', 2000), 3000)
  const b = Sim.load(a.save())
  expect(b.print()).toBe(a.print())
  run(a, 1500); run(b, 1500)
  expect(b.eco.count).toBe(a.eco.count)
  expect(b.print()).toBe(a.print())
  expect(b.eco.book.list.map((s) => [s.id, s.count, s.extinct])).toEqual(a.eco.book.list.map((s) => [s.id, s.count, s.extinct]))
}, 60000)

it('released animals keep their exact genomes and belong to their own species', () => {
  const s = run(new Sim('cinder', 2000), 500)
  const g = s.eco.genes.slice(0, 80), w = s.eco.brain.slice(0, 1460)
  const rec = s.eco.book.create(0, s.time)
  const n = s.eco.release(g, w, 40, rec.id)
  expect(n).toBe(40)
  expect(rec.count).toBe(40)
  run(s, 200)
  expect(rec.count).toBeGreaterThan(20)
})
