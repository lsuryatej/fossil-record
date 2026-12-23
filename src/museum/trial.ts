import { Rng } from '../sim/rng'
import { graft } from './fear'
import { NG } from '../sim/genome'
import { P } from '../sim/params'
import { Sim } from '../sim/sim'

/** Members of a species and of everything that has since split from it. */
export function family(sim: Sim, id: number): number {
  const kin = new Set([id])
  let n = 0
  for (const s of sim.eco.book.list) { if (kin.has(s.parent)) kin.add(s.id); if (kin.has(s.id) && s.extinct < 0) n += s.count }
  return n
}

export interface Twist { /** Give every grazer there the danger senses of this older brain. */ wiring?: Float32Array; /** Let visitors land only where this is true. */ land?: (cell: number) => boolean }
export interface Landing { left: number; /** Visitors able to hunt on arrival. */ armed: number; /** Of those left, how many can hunt. */ hunters: number; /** Different animals the visitors were copied from. */ stock: number }

/** Set `count` animals of a species down in another age and see how many of their kind live after `ticks`. */
export function land(from: ArrayBuffer, species: number, into: ArrayBuffer, count: number, ticks: number, landing: number, twist: Twist = {}): Landing {
  const sim = Sim.load(into), eco = sim.eco
  if (twist.wiring) graft(eco, twist.wiring)
  sim.rng.state = new Rng(0xf055 + landing * 7919).state
  const s = Sim.stock(from, species, count), rec = eco.book.create(0, sim.time), soil = sim.world.fertility, kept = soil.slice()
  if (twist.land) for (let c = 0; c < soil.length; c++) if (!twist.land(c)) soil[c] = 0
  eco.release(s.genes, s.brains, count, rec.id)
  soil.set(kept)
  const hunters = () => {
    const kin = new Set([rec.id]); let n = 0
    for (const q of eco.book.list) if (kin.has(q.parent)) kin.add(q.id)
    for (let i = 0; i < eco.hi; i++) if (eco.alive[i] && kin.has(eco.species[i]) && eco.diet[i] > P.PRED_DIET) n++
    return n
  }
  const armed = hunters(), stock = s.genes.length / NG
  for (let t = 1; t <= ticks; t++) {
    sim.step()
    if (t % 100 === 0) { eco.events.length = 0; if (!family(sim, rec.id)) return { left: 0, armed, hunters: 0, stock } }
  }
  return { left: family(sim, rec.id), armed, hunters: hunters(), stock }
}
