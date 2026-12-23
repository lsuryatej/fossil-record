import { dustAt, impacts, warmAt, type Impact } from './climate';
import { DAY_LEN, DT, WEATHER_EVERY } from './constants';
import { Eco } from './eco';
import { NG, NW } from './genome';
import { P } from './params';
import { hashString, Rng } from './rng';
import { seasonAt, sunDirAt } from './time';
import { Weather } from './weather';
import { generateWorld, type World } from './world';

export const START_TIME = DAY_LEN * 0.18;

export class Sim {
  readonly seed: number;
  readonly world: World;
  readonly weather: Weather;
  readonly rng: Rng;
  readonly eco: Eco;
  tick = 0;
  time = START_TIME;
  private sun = [1, 0, 0];
  readonly impacts: Impact[];

  constructor(readonly seedText: string, readonly maxAgents = 5000) {
    this.seed = hashString(seedText);
    this.world = generateWorld(this.seed);
    this.impacts = impacts(this.seed, 100 * 3600);
    this.rng = new Rng(this.seed ^ 0x5bd1e995);
    this.weather = new Weather(this.world, this.rng);
    this.eco = new Eco(this.world, this.weather, this.rng, maxAgents);
    this.eco.time = this.time;
    // Two founding species: grazers, and a small population of hunters.
    const founders = Math.floor(maxAgents * P.START_FRACTION);
    const hunters = Math.floor(founders * P.HUNTER_FRACTION);
    const grazer = this.eco.book.create(0, this.time);
    this.eco.seedFounders(founders - hunters, grazer.id);
    const hunter = this.eco.book.create(0, this.time);
    this.eco.seedFounders(hunters, hunter.id, true);
    this.eco.book.recount(this.time);
  }

  step(): void {
    this.tick++;
    this.time = START_TIME + this.tick * DT;
    const season = seasonAt(this.time);
    if (this.tick % WEATHER_EVERY === 0) this.weather.step(this.time, season);
    sunDirAt(this.time, this.sun);
    this.setClimate();
    this.eco.step(this.tick, this.time, season, this.sun);
  }

  private setClimate(): void {
    this.eco.warm = warmAt(this.seed, this.time);
    this.eco.dust = dustAt(this.impacts, this.time);
  }

  /**
   * The whole world as bytes: a JSON head, then raw columns. Save on a multiple of 50 ticks, when the slower
   * clocks (weather, plants, species) have all just run, and a resumed world goes on exactly as the original did.
   */
  save(): ArrayBuffer {
    if (this.tick % 50) throw new Error('Worlds can only be saved every 50 ticks');
    const { head, columns } = this.eco.dump();
    const parts = [...columns, this.weather.q, this.weather.soil];
    const text = new TextEncoder().encode(JSON.stringify({
      seed: this.seedText, cap: this.maxAgents, tick: this.tick, rng: this.rng.state, eco: head, book: this.eco.book.dump(), sizes: parts.map((p) => p.byteLength),
    }));
    const at = Math.ceil((4 + text.length) / 4) * 4;
    const out = new Uint8Array(at + parts.reduce((a, p) => a + p.byteLength, 0));
    new DataView(out.buffer).setUint32(0, text.length, true);
    out.set(text, 4);
    let o = at;
    for (const p of parts) { out.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), o); o += p.byteLength; }
    return out.buffer;
  }

  /** Genes and brains of up to `max` members of a species, read straight from a saved world without waking it. */
  static stock(buffer: ArrayBuffer, species: number, max = 60): { genes: Float32Array; brains: Float32Array; n: number } {
    const len = new DataView(buffer).getUint32(0, true);
    const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, len)));
    const at: number[] = [];
    let o = Math.ceil((4 + len) / 4) * 4;
    for (const n of h.sizes as number[]) { at.push(o); o += n; }
    const n = h.eco.slots.length as number;
    const genes = new Float32Array(buffer, at[10], n * NG), brains = new Float32Array(buffer, at[11], n * NW), kind = new Int32Array(buffer, at[15], n);
    const all: number[] = [];
    for (let k = 0; k < n; k++) if (kind[k] === species) all.push(k);
    // Spread evenly through the population, so relatives in neighbouring slots do not crowd the sample.
    const take = Math.min(max, all.length), g = new Float32Array(take * NG), w = new Float32Array(take * NW);
    for (let j = 0; j < take; j++) {
      const k = all[Math.floor((j * all.length) / take)];
      g.set(genes.subarray(k * NG, k * NG + NG), j * NG);
      w.set(brains.subarray(k * NW, k * NW + NW), j * NW);
    }
    return { genes: g, brains: w, n: take };
  }

  static load(buffer: ArrayBuffer): Sim {
    const len = new DataView(buffer).getUint32(0, true);
    const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, len)));
    const sim = new Sim(h.seed, h.cap);
    let o = Math.ceil((4 + len) / 4) * 4;
    const columns = (h.sizes as number[]).map((n) => { const b = buffer.slice(o, o + n); o += n; return b; });
    sim.tick = h.tick;
    sim.time = START_TIME + h.tick * DT;
    const soil = new Float32Array(columns.pop()!), q = new Float32Array(columns.pop()!);
    sim.weather.restore(q, soil);
    sim.setClimate();
    sim.eco.restore(h.eco, columns, sim.time, seasonAt(sim.time));
    sim.eco.book.restore(h.book);
    sim.rng.state = h.rng;
    return sim;
  }

  /** A fingerprint of every living animal's exact position, energy and genes. */
  print(): string {
    const e = this.eco;
    let h = 2166136261;
    const mix = (v: number) => { h = Math.imul(h ^ v, 16777619) >>> 0; };
    const f = new Float32Array(1), u = new Uint32Array(f.buffer);
    for (let i = 0; i < e.hi; i++) {
      if (!e.alive[i]) continue;
      mix(e.id[i]); mix(e.species[i]);
      for (const a of [e.px, e.py, e.pz, e.energy]) { f[0] = a[i]; mix(u[0]); }
      for (let k = 0; k < NG; k++) { f[0] = e.genes[i * NG + k]; mix(u[0]); }
    }
    return h.toString(16).padStart(8, '0');
  }

  /** RGBA8 per sim cell: plant, cloud, soil moisture, carrion. */
  packDyn(out: Uint8Array): void {
    const n = this.world.grid.count;
    const { cloud, soil } = this.weather;
    const plant = this.eco.plant;
    for (let c = 0; c < n; c++) {
      const o = c * 4;
      const p = plant[c];
      out[o] = (p > 1 ? 1 : p) * 255;
      out[o + 1] = cloud[c] * 255;
      out[o + 2] = soil[c] * 255;
      out[o + 3] = 255;
    }
  }

  /** RGBA8 per sim cell: sea-level temperature, moisture, fertility, land. */
  packClimate(out: Uint8Array): void {
    const w = this.world;
    for (let c = 0; c < w.grid.count; c++) {
      const o = c * 4;
      out[o] = w.tempSea[c] * 255;
      out[o + 1] = w.moist[c] * 255;
      out[o + 2] = w.fertility[c] * 255;
      out[o + 3] = w.land[c] ? 255 : 0;
    }
  }
}
