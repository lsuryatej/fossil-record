import type { Eco } from '../sim/eco'
import { B1, B2, I_ENERGY, I_TERRAIN, I_THREAT_FWD, NH, NI, NW, W1, W2 } from '../sim/genome'
import { dtanh } from '../sim/math'

const input = new Float32Array(NI)
/** The two decisions a brain makes for a given set of senses: turn (right is positive) and run. */
export function decide(brain: Float32Array, o: number, x: Float32Array): [number, number] {
  let turn = brain[o + B2], run = brain[o + B2 + 1]
  for (let h = 0; h < NH; h++) {
    let a = brain[o + B1 + h]
    for (let i = 0; i < NI; i++) a += brain[o + W1 + h * NI + i] * x[i]
    a = dtanh(a); turn += brain[o + W2 + h] * a; run += brain[o + W2 + NH + h] * a
  }
  return [dtanh(turn), dtanh(run)]
}

/**
 * How hard an animal turns away from a hunter close beside it, all else calm. 1 is a full swerve away, 0 is
 * indifference, below 0 means it turns towards the hunter.
 */
export function flinch(brain: Float32Array, o: number): number {
  input.fill(0); input[I_ENERGY] = 0.6; input[I_TERRAIN] = 1; input[I_THREAT_FWD + 2] = 0.7
  input[I_THREAT_FWD + 1] = 1; const right = decide(brain, o, input)[0]
  input[I_THREAT_FWD + 1] = -1; const left = decide(brain, o, input)[0]
  return (left - right) / 2
}

/** Mean flinch over everything that mostly grazes. */
export function fear(eco: Eco): number {
  let sum = 0, n = 0
  for (let i = 0; i < eco.hi; i++) if (eco.alive[i] && eco.diet[i] < 0.22) { sum += flinch(eco.brain, i * NW); n++ }
  return n ? sum / n : 0
}

/** Give every grazer the danger wiring of an earlier age: what each hidden unit hears of a threat, and nothing else. */
export function graft(eco: Eco, old: Float32Array): number {
  let n = 0
  for (let i = 0; i < eco.hi; i++) {
    if (!eco.alive[i] || eco.diet[i] >= 0.22) continue
    for (let h = 0; h < NH; h++) for (let k = 0; k < 3; k++) { const at = W1 + h * NI + I_THREAT_FWD + k; eco.brain[i * NW + at] = old[at] }
    n++
  }
  return n
}

/** The average brain of the grazers in a world. */
export function average(eco: Eco): Float32Array {
  const m = new Float64Array(NW); let n = 0
  for (let i = 0; i < eco.hi; i++) if (eco.alive[i] && eco.diet[i] < 0.22) { for (let k = 0; k < NW; k++) m[k] += eco.brain[i * NW + k]; n++ }
  return Float32Array.from(m, (v) => v / Math.max(1, n))
}
