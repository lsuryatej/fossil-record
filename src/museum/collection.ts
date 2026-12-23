/** What scripts/dig.ts writes and the museum reads. Times are in sim seconds; one row every `step` seconds. */
export interface Specimen {
  id: number
  parent: number
  name: string
  born: number
  /** -1 if still alive when the record ends. */
  died: number
  peak: number
  /** Row of the first count. */
  from: number
  counts: number[]
  /** Mean genes, 0..1, when it was most abundant. */
  size: number; speed: number; sense: number; diet: number; therm: number
  hue: number
  /** Starved, eaten, wrong climate, old age. */
  ends: [number, number, number, number]
  kids: number
  /** Saved world to visit it in, or -1. */
  world: number
  /** Sixty released into the last age: how many of their kind lived ten minutes later, for each landing. */
  trial?: number[]
  /** The same landings, with every grazer given the danger senses of the first saved world. */
  graft?: number[]
}
export interface Collection {
  seed: string
  cap: number
  step: number
  rows: number
  warm: number[]
  dust: number[]
  plants: number[]
  generation: number[]
  population: number[]
  /** Animals able to hunt, whatever species they belong to. */
  hunters: number[]
  /** How hard the average grazer turns away from a hunter beside it, 0 to 1. */
  fear: number[]
  impacts: { time: number; size: number }[]
  species: Specimen[]
  /** One species released into every saved world: counts after ten minutes, a row per world. */
  invader?: { id: number; left: number[][]; /** In its own saved world: members on its main landmass, members in all, and that landmass's share of all land. */ home: [number, number, number] }
  /** `print` is the world's fingerprint 500 ticks after it was saved. A resumed copy must reach the same one. */
  worlds: { time: number; tick: number; file: string; print: string }[]
}
