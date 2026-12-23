// Messages between the main thread and the sim worker.
import type { SimEvent } from './eco';
import type { SpeciesRec } from './species';

export type ToWorker =
  | { type: 'init'; seed: string; heightRes: number; maxAgents: number }
  /** Resume a saved world, and let it run on until the visited species is in daylight. `guests` are animals from another age, set down in it as a species of their own. */
  | { type: 'load'; world: ArrayBuffer; heightRes: number; visit: number; guests?: { world: ArrayBuffer; species: number; count: number } }
  | { type: 'speed'; speed: number }
  | { type: 'focus'; id: number }
  | { type: 'lineage'; id: number; expand?: number };

export interface WorldMsg {
  type: 'world';
  seed: string;
  /** Species id given to released guests, or 0. */
  guests: number;
  heightRes: number;
  /** 6 * heightRes^2 * 4 half floats: normal xyz + elevation. */
  height: Uint16Array;
  /** 6 * heightRes^2 elevations for CPU lookups. */
  elev: Float32Array;
  /** 6 * SIM_N^2 * 4 bytes. */
  climate: Uint8Array;
  genMs: number;
}

export interface StateMsg {
  type: 'state';
  tick: number;
  time: number;
  /** Achieved speed multiplier over the last half second. */
  speed: number;
  /** Milliseconds of sim work per tick, averaged. */
  tickMs: number;
}

export interface FieldsMsg {
  type: 'fields';
  time: number;
  dyn: Uint8Array;
}

/** Per-slot agent snapshot. Slots are stable for a creature's life; id 0 marks an empty slot. */
export interface AgentsMsg {
  type: 'agents';
  time: number;
  n: number;
  count: number;
  pos: Float32Array; // 3n
  head: Float32Array; // 3n
  /** size, speed fraction, energy fraction, age */
  a: Float32Array; // 4n
  /** diet, hue gene, glow gene, speed gene */
  b: Float32Array; // 4n
  id: Uint32Array;
  species: Int32Array;
  flags: Uint8Array;
}

export interface HistorySample {
  time: number;
  /** Pairs of species id and count. */
  counts: number[];
}

export interface StatsMsg {
  type: 'stats';
  time: number;
  count: number;
  births: number;
  deaths: number;
  kills: number;
  matings: number;
  clones: number;
  immigrations: number;
  capHits: number;
  /** Mean plant density over land. */
  plant: number;
  species: SpeciesRec[];
  speciesEver: number;
  samples: HistorySample[];
  events: SimEvent[];
}

export interface FocusMsg {
  type: 'focus';
  id: number;
  alive: boolean;
  slot: number;
  gen: number;
  species: number;
  age: number;
  energy: number;
  emax: number;
  genes: number[];
  sense: number;
  brain: number[];
  inputs: number[];
  outputs: number[];
  threat: number;
  prey: number;
  mate: number;
  children: number;
}

export interface LineageNode {
  id: number;
  parent: number;
  gen: number;
  species: number;
  born: number;
  died: number;
  kids: number;
  size: number;
  diet: number;
  hue: number;
}

export interface LineageMsg {
  type: 'lineage';
  id: number;
  chain: LineageNode[];
  expand: number;
  children: LineageNode[];
}

export type FromWorker = WorldMsg | StateMsg | FieldsMsg | AgentsMsg | StatsMsg | FocusMsg | LineageMsg;
