import { Rng } from './rng';

// Genes, each stored normalised in [0, 1].
export const G_SIZE = 0;
export const G_SPEED = 1;
export const G_HUE = 2; // cosmetic, circular
export const G_SENSE = 3;
export const G_DIET = 4;
export const G_REPRO = 5;
export const G_THERM = 6;
export const G_GLOW = 7; // cosmetic, circular
export const NG = 8;
/** Genes that count towards genome distance. Hue and glow are cosmetic and never split a species. */
export const FUNCTIONAL = [G_SIZE, G_SPEED, G_SENSE, G_DIET, G_REPRO, G_THERM];

// Brain: 15 inputs -> 8 hidden (tanh) -> 2 outputs (tanh). Flat weight layout:
//   [0, 120)   W1, row-major by hidden unit: W1[h * 15 + i]
//   [120, 128) b1
//   [128, 144) W2, row-major by output: W2[o * 8 + h]
//   [144, 146) b2
export const NI = 15;
export const NH = 8;
export const NO = 2;
export const W1 = 0;
export const B1 = NH * NI; // 120
export const W2 = B1 + NH; // 128
export const B2 = W2 + NO * NH; // 144
export const NW = B2 + NO; // 146

// Input indices.
export const I_PLANT_FWD = 0;
export const I_PLANT_RIGHT = 1;
export const I_PLANT_HERE = 2;
export const I_PREY_FWD = 3;
export const I_PREY_RIGHT = 4;
export const I_PREY_PROX = 5;
export const I_THREAT_FWD = 6;
export const I_THREAT_RIGHT = 7;
export const I_THREAT_PROX = 8;
export const I_MATE_FWD = 9;
export const I_MATE_RIGHT = 10;
export const I_MATE_PROX = 11;
export const I_ENERGY = 12;
export const I_TERRAIN = 13;
export const I_THERMAL = 14;
export const INPUT_NAMES = [
  'plantFwd', 'plantRight', 'plantHere', 'preyFwd', 'preyRight', 'preyProx', 'threatFwd', 'threatRight',
  'threatProx', 'mateFwd', 'mateRight', 'mateProx', 'energy', 'terrainAhead', 'thermal',
];

export const sizeOf = (g: number) => 0.6 + 1.8 * g;
export const speedOf = (g: number) => 0.8 + 3.2 * g;
export const senseOf = (g: number) => 4 + 16 * g;
export const reproOf = (g: number) => 0.45 + 0.45 * g;

/** sqrt(mean squared difference) over the functional genes. */
export function geneDist(a: Float32Array, ao: number, b: Float32Array, bo: number): number {
  let s = 0;
  for (let k = 0; k < FUNCTIONAL.length; k++) {
    const d = a[ao + FUNCTIONAL[k]] - b[bo + FUNCTIONAL[k]];
    s += d * d;
  }
  return Math.sqrt(s / FUNCTIONAL.length);
}

/** sqrt(mean squared weight difference) / 2. */
export function brainDist(a: Float32Array, ao: number, b: Float32Array, bo: number): number {
  let s = 0;
  for (let k = 0; k < NW; k++) {
    const d = a[ao + k] - b[bo + k];
    s += d * d;
  }
  return Math.sqrt(s / NW) * 0.5;
}

/** The one genome distance, used for both mate compatibility and species splitting. */
export function genomeDist(
  ga: Float32Array, gao: number, wa: Float32Array, wao: number,
  gb: Float32Array, gbo: number, wb: Float32Array, wbo: number,
): number {
  return geneDist(ga, gao, gb, gbo) + 0.5 * brainDist(wa, wao, wb, wbo);
}

/** Weak hand-set instinct: steer to food, flee threats, chase prey, seek mates, turn from water. */
export function instinctBrain(w: Float32Array, o: number, rng: Rng, noise: number): void {
  for (let k = 0; k < NW; k++) w[o + k] = rng.gauss() * noise;
  const w1 = (h: number, i: number, v: number) => { w[o + W1 + h * NI + i] += v; };
  const w2 = (out: number, h: number, v: number) => { w[o + W2 + out * NH + h] += v; };
  w1(0, I_PLANT_RIGHT, 2.5);
  w1(1, I_THREAT_RIGHT, 3.0);
  w1(2, I_PREY_RIGHT, 3.0);
  w1(3, I_MATE_RIGHT, 2.5);
  w1(4, I_PLANT_HERE, -2.2); w1(4, I_THREAT_PROX, 2.5); w1(4, I_PREY_PROX, 2.0); w1(4, I_MATE_PROX, 1.0); w1(4, I_PLANT_FWD, 1.0);
  w[o + B1 + 4] += 0.9;
  w1(5, I_TERRAIN, -3.0);
  w[o + B1 + 5] += -2.0;
  w1(6, I_ENERGY, -1.5);
  w[o + B1 + 6] += 0.6;
  w1(7, I_THERMAL, 1.5);
  // Turning away from deep water outweighs every other urge, or creatures stall at the shore.
  w2(0, 0, 1.4); w2(0, 1, -2.2); w2(0, 2, 1.6); w2(0, 3, 1.0); w2(0, 5, 4.0);
  w[o + B2 + 0] += 4.0;
  w2(1, 4, 1.6); w2(1, 6, 0.5); w2(1, 5, -0.8);
  w[o + B2 + 1] += -0.6;
}
