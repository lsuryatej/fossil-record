import { Rng } from '../sim/rng'
import { graft } from './fear'
import { Sim } from '../sim/sim'

/** Members of a species and of everything that has since split from it. */
export function family(sim: Sim, id: number): number {
  const kin = new Set([id])
  let n = 0
  for (const s of sim.eco.book.list) { if (kin.has(s.parent)) kin.add(s.id); if (kin.has(s.id) && s.extinct < 0) n += s.count }
  return n
}

/**
 * Set `count` animals of a species down in another age and return how many of their kind live after `ticks`.
 * With `wiring`, every grazer there is first given the danger senses of that older brain.
 */
export function release(from: ArrayBuffer, species: number, into: ArrayBuffer, count: number, ticks: number, landing: number, wiring?: Float32Array): number {
  const sim = Sim.load(into)
  if (wiring) graft(sim.eco, wiring)
  sim.rng.state = new Rng(0xf055 + landing * 7919).state
  const s = Sim.stock(from, species, count), rec = sim.eco.book.create(0, sim.time)
  sim.eco.release(s.genes, s.brains, count, rec.id)
  for (let t = 1; t <= ticks; t++) {
    sim.step()
    if (t % 100 === 0) { sim.eco.events.length = 0; if (!family(sim, rec.id)) return 0 }
  }
  return family(sim, rec.id)
}
