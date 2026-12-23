import { DT, FINE_N, LAPSE, R, SEASON_TEMP, SIM_N } from './constants';
import { dirToCell } from './cubegrid';
import {
  B1, B2, G_DIET, G_GLOW, G_HUE, G_REPRO, G_SENSE, G_SIZE, G_SPEED, G_THERM, NG, NH, NI, NW, W1, W2,
  genomeDist, instinctBrain, reproOf, senseOf, sizeOf, speedOf,
} from './genome';
import { Lineage } from './lineage';
import { clamp, dtanh, pow15, smoothstep } from './math';
import { P } from './params';
import { Rng } from './rng';
import { SpatialHash } from './spatial';
import { SpeciesBook } from './species';
import type { Weather } from './weather';
import type { World } from './world';

export interface SimEvent {
  kind: 'speciation' | 'extinction' | 'kill' | 'immigration';
  time: number;
  /** Agent id or species id the event is about. */
  subject: number;
  other: number;
  x: number;
  y: number;
  z: number;
}

export const FLAG_EATING = 1;
export const FLAG_FLEEING = 2;
export const FLAG_CHASING = 4;
export const FLAG_READY = 8;

const inp = new Float32Array(NI);
const hid = new Float32Array(NH);

/** Agents, plants, carrion and the rules that connect them. */
export class Eco {
  readonly cap: number;
  hi = 0;
  count = 0;
  nextId = 1;

  readonly alive: Uint8Array;
  readonly px: Float32Array; readonly py: Float32Array; readonly pz: Float32Array;
  readonly hx: Float32Array; readonly hy: Float32Array; readonly hz: Float32Array;
  readonly energy: Float32Array;
  readonly age: Float32Array;
  readonly cool: Float32Array;
  readonly acd: Float32Array;
  readonly genes: Float32Array;
  readonly brain: Float32Array;
  readonly id: Uint32Array;
  readonly parent: Uint32Array;
  readonly gen: Uint32Array;
  readonly species: Int32Array;
  // Phenotype cache, derived from genes.
  readonly size: Float32Array;
  readonly mass: Float32Array;
  readonly vmax: Float32Array;
  readonly sense: Float32Array;
  readonly diet: Float32Array;
  readonly reproT: Float32Array;
  readonly therm: Float32Array;
  readonly emax: Float32Array;
  readonly plantEff: Float32Array;
  readonly meatEff: Float32Array;
  readonly basal: Float32Array;
  readonly senseCost: Float32Array;
  // Behaviour state.
  readonly turn: Float32Array;
  readonly thrust: Float32Array;
  readonly speed: Float32Array;
  readonly flags: Uint8Array;
  readonly tThreat: Int32Array;
  readonly tPrey: Int32Array;
  readonly tMate: Int32Array;
  private free: Int32Array;
  private freeN = 0;

  /** Plant density per sim cell, 0..1. */
  readonly plant: Float32Array;
  /** Carrion energy per sim cell. */
  readonly meat: Float32Array;
  /** Size gene that grazes best in each cell: small in wet country, large in dry. */
  readonly sizeOpt: Float32Array;
  /** Current temperature per sim cell. */
  readonly tempNow: Float32Array;
  /** Energy scale of the world, so the carrying capacity follows the agent budget. */
  readonly richness: number;

  readonly hash: SpatialHash;
  readonly lineage = new Lineage();
  readonly book: SpeciesBook;
  events: SimEvent[] = [];
  // Counters since the last stats read.
  births = 0;
  deaths = 0;
  kills = 0;
  matings = 0;
  clones = 0;
  capHits = 0;
  immigrations = 0;
  /** Slot whose brain inputs are copied out each think, for the inspector. Does not affect the sim. */
  focusSlot = -1;
  readonly focusInputs = new Float32Array(NI);
  rafts = 0;
  /** Set by the sim before each step. */
  warm = 0;
  dust = 0;
  /** Deaths by species since the last read: starved, eaten, wrong climate, old age. Kept for the museum's records; the sim never reads it. */
  readonly ends = new Map<number, [number, number, number, number]>();
  time = 0;

  constructor(private world: World, private weather: Weather, private rng: Rng, cap: number) {
    this.cap = cap;
    const f = () => new Float32Array(cap);
    this.alive = new Uint8Array(cap);
    this.px = f(); this.py = f(); this.pz = f();
    this.hx = f(); this.hy = f(); this.hz = f();
    this.energy = f(); this.age = f(); this.cool = f(); this.acd = f();
    this.genes = new Float32Array(cap * NG);
    this.brain = new Float32Array(cap * NW);
    this.id = new Uint32Array(cap);
    this.parent = new Uint32Array(cap);
    this.gen = new Uint32Array(cap);
    this.species = new Int32Array(cap);
    this.size = f(); this.mass = f(); this.vmax = f(); this.sense = f(); this.diet = f();
    this.reproT = f(); this.therm = f(); this.emax = f(); this.plantEff = f(); this.meatEff = f();
    this.basal = f(); this.senseCost = f();
    this.turn = f(); this.thrust = f(); this.speed = f();
    this.flags = new Uint8Array(cap);
    this.tThreat = new Int32Array(cap).fill(-1);
    this.tPrey = new Int32Array(cap).fill(-1);
    this.tMate = new Int32Array(cap).fill(-1);
    this.free = new Int32Array(cap);

    const n = world.grid.count;
    this.plant = new Float32Array(n);
    this.meat = new Float32Array(n);
    this.tempNow = new Float32Array(n);
    this.sizeOpt = new Float32Array(n);
    for (let c = 0; c < n; c++) this.sizeOpt[c] = 0.15 + 0.7 * (1 - world.moist[c]);
    this.richness = cap / 5000;
    this.hash = new SpatialHash(cap);
    this.book = new SpeciesBook(this);
    for (let c = 0; c < n; c++) this.plant[c] = world.fertility[c] * (0.45 + 0.55 * weather.soil[c]);
  }

  // ---------- saved worlds ----------

  /** Everything the next tick depends on. Living slots only, but in place, because slot order is part of the state. */
  dump(): { head: { hi: number; nextId: number; slots: number[]; free: number[] }; columns: (Float32Array | Uint32Array | Int32Array)[] } {
    const slots: number[] = [];
    for (let i = 0; i < this.hi; i++) if (this.alive[i]) slots.push(i);
    const pick = <T extends Float32Array | Uint32Array | Int32Array>(a: T, w = 1): T => {
      const out = new (a.constructor as new (n: number) => T)(slots.length * w);
      slots.forEach((s, k) => out.set(a.subarray(s * w, s * w + w), k * w));
      return out;
    };
    return {
      head: { hi: this.hi, nextId: this.nextId, slots, free: Array.from(this.free.subarray(0, this.freeN)) },
      columns: [...this.columns().map(([a, w]) => pick(a, w)), this.plant, this.meat],
    };
  }

  private columns(): [Float32Array | Uint32Array | Int32Array, number][] {
    return [
      [this.px, 1], [this.py, 1], [this.pz, 1], [this.hx, 1], [this.hy, 1], [this.hz, 1], [this.energy, 1], [this.age, 1], [this.cool, 1], [this.acd, 1],
      [this.genes, NG], [this.brain, NW], [this.id, 1], [this.parent, 1], [this.gen, 1], [this.species, 1],
      [this.turn, 1], [this.thrust, 1], [this.speed, 1], [this.tThreat, 1], [this.tPrey, 1], [this.tMate, 1],
    ];
  }

  restore(head: { hi: number; nextId: number; slots: number[]; free: number[] }, columns: ArrayBuffer[], time: number, season: number): void {
    this.alive.fill(0);
    this.flags.fill(0);
    this.hi = head.hi;
    this.nextId = head.nextId;
    this.count = head.slots.length;
    this.free.set(head.free);
    this.freeN = head.free.length;
    this.columns().forEach(([a, w], c) => {
      const from = new (a.constructor as new (b: ArrayBuffer) => typeof a)(columns[c]);
      head.slots.forEach((s, k) => a.set(from.subarray(k * w, k * w + w), s * w));
    });
    this.plant.set(new Float32Array(columns[22]));
    this.meat.set(new Float32Array(columns[23]));
    for (const i of head.slots) { this.alive[i] = 1; this.decode(i); }
    for (let c = 0; c < this.tempNow.length; c++) this.tempNow[c] = this.cellTemp(c, season);
    this.time = time;
    this.events = [];
    this.lineage.recs.clear();
    for (const i of head.slots) this.remember(i);
  }

  private remember(i: number): void {
    this.lineage.add({
      id: this.id[i], parent: this.parent[i], gen: this.gen[i], species: this.species[i], born: this.time - this.age[i], died: -1, kids: 0,
      size: this.size[i], diet: this.diet[i], hue: this.genes[i * NG + G_HUE],
    });
  }

  /**
   * Bring animals from another time into this world: exact genomes, dropped in small groups on land that suits them.
   * Returns how many found a place.
   */
  release(genes: Float32Array, brains: Float32Array, n: number, species: number): number {
    const { rng, world } = this;
    const stock = genes.length / NG;
    let placed = 0, cx = 0, cy = 0, cz = 0, pack = 0;
    for (let tries = 0; placed < n && tries < n * 400; tries++) {
      const from = placed % stock;
      let x = rng.gauss(), y = rng.gauss(), z = rng.gauss();
      if (pack > 0) { x = cx + x * 0.04; y = cy + y * 0.04; z = cz + z * 0.04; }
      const l = Math.sqrt(x * x + y * y + z * z);
      if (l < 1e-3) continue;
      x /= l; y /= l; z /= l;
      if (world.fineElev[dirToCell(x, y, z, FINE_N)] < 0.05) continue;
      const c = dirToCell(x, y, z, SIM_N);
      if (world.fertility[c] < 0.25) continue;
      const off = this.tempNow[c] - genes[from * NG + G_THERM];
      if (off * off > 0.0225 && tries < n * 200) continue;
      const i = this.allocSlot();
      if (i < 0) break;
      this.genes.set(genes.subarray(from * NG, from * NG + NG), i * NG);
      this.brain.set(brains.subarray(from * NW, from * NW + NW), i * NW);
      this.decode(i);
      this.alive[i] = 1;
      this.px[i] = x; this.py[i] = y; this.pz[i] = z;
      this.randomHeading(i);
      this.energy[i] = this.emax[i] * (0.4 + 0.2 * rng.next());
      this.age[i] = rng.next() * 200;
      this.cool[i] = rng.next() * 60;
      this.acd[i] = 0;
      this.id[i] = this.nextId++;
      this.parent[i] = 0; this.gen[i] = 0; this.species[i] = species;
      this.turn[i] = 0; this.thrust[i] = 0.5; this.speed[i] = 0; this.flags[i] = 0;
      this.tThreat[i] = this.tPrey[i] = this.tMate[i] = -1;
      this.remember(i);
      this.count++;
      placed++;
      if (pack > 0) pack--;
      else { cx = x; cy = y; cz = z; pack = 9; }
    }
    this.book.recount(this.time);
    return placed;
  }

  // ---------- setup ----------

  private decode(i: number): void {
    const g = i * NG;
    const genes = this.genes;
    const s = sizeOf(genes[g + G_SIZE]);
    const d = genes[g + G_DIET];
    const r = senseOf(genes[g + G_SENSE]);
    this.size[i] = s;
    this.mass[i] = s * s;
    this.vmax[i] = speedOf(genes[g + G_SPEED]);
    this.sense[i] = r;
    this.diet[i] = d;
    this.reproT[i] = reproOf(genes[g + G_REPRO]);
    this.therm[i] = genes[g + G_THERM];
    this.emax[i] = P.EMAX_PER_MASS * s * s;
    this.plantEff[i] = pow15(1 - d);
    // Linear, so a grazer line can drift into scavenging and from there into hunting.
    this.meatEff[i] = d;
    this.basal[i] = P.BASAL * pow15(s);
    this.senseCost[i] = P.SENSE * (r / 10) * (r / 10);
  }

  private allocSlot(): number {
    if (this.freeN > 0) return this.free[--this.freeN];
    if (this.hi < this.cap) return this.hi++;
    return -1;
  }

  private randomHeading(i: number): void {
    const rng = this.rng;
    const x = this.px[i], y = this.py[i], z = this.pz[i];
    let ax = rng.next() - 0.5, ay = rng.next() - 0.5, az = rng.next() - 0.5;
    const d = ax * x + ay * y + az * z;
    ax -= d * x; ay -= d * y; az -= d * z;
    const l = Math.sqrt(ax * ax + ay * ay + az * az);
    if (l < 1e-6) { this.hx[i] = y; this.hy[i] = z; this.hz[i] = x; this.orth(i); return; }
    this.hx[i] = ax / l; this.hy[i] = ay / l; this.hz[i] = az / l;
  }

  private orth(i: number): void {
    const x = this.px[i], y = this.py[i], z = this.pz[i];
    let hx = this.hx[i], hy = this.hy[i], hz = this.hz[i];
    const d = hx * x + hy * y + hz * z;
    hx -= d * x; hy -= d * y; hz -= d * z;
    const l = 1 / Math.sqrt(hx * hx + hy * hy + hz * hz);
    this.hx[i] = hx * l; this.hy[i] = hy * l; this.hz[i] = hz * l;
  }

  /** Place founders on fertile land inside their comfort band. Returns the number placed. */
  seedFounders(n: number, species: number, hunter = false): number {
    const { rng, world } = this;
    let placed = 0;
    // Hunters start in small packs so they can find each other to mate.
    let cx = 0, cy = 0, cz = 0, pack = 0;
    for (let tries = 0; placed < n && tries < n * 400; tries++) {
      let x = rng.gauss(), y = rng.gauss(), z = rng.gauss();
      if (hunter && pack > 0) { x = cx + x * 0.04; y = cy + y * 0.04; z = cz + z * 0.04; }
      const l = Math.sqrt(x * x + y * y + z * z);
      if (l < 1e-3) continue;
      x /= l; y /= l; z /= l;
      if (world.fineElev[dirToCell(x, y, z, FINE_N)] < 0.05) continue;
      const c = dirToCell(x, y, z, SIM_N);
      if (world.fertility[c] < 0.15 + rng.next() * 0.5) continue;
      const t = this.cellTemp(c, 0);
      if (t < 0.32 || t > 0.9) continue;
      const i = this.allocSlot();
      if (i < 0) break;
      const g = i * NG;
      const genes = this.genes;
      const v = (base: number) => clamp(base + rng.gauss() * 0.05, 0.02, 0.98);
      genes[g + G_SIZE] = v(hunter ? 0.45 : 0.35);
      genes[g + G_SPEED] = v(hunter ? 0.5 : 0.35);
      genes[g + G_HUE] = v(0.5);
      genes[g + G_SENSE] = v(hunter ? 0.55 : 0.4);
      genes[g + G_DIET] = v(hunter ? 0.78 : 0.1);
      genes[g + G_REPRO] = v(hunter ? 0.15 : 0.5);
      // Founders lean a little towards the climate where they start, a head start on local adaptation.
      genes[g + G_THERM] = v(0.6 + 0.35 * (t - 0.6));
      genes[g + G_GLOW] = v(0.5);
      instinctBrain(this.brain, i * NW, rng, 0.05);
      // Hunters amble until they sense prey; running all day would starve them.
      if (hunter) this.brain[i * NW + B1 + 4] -= 1.1;
      this.decode(i);
      this.alive[i] = 1;
      this.px[i] = x; this.py[i] = y; this.pz[i] = z;
      this.randomHeading(i);
      // Below the breeding threshold, with staggered cooldowns, so the founders do not all breed at once.
      this.energy[i] = this.emax[i] * (0.4 + 0.2 * rng.next());
      this.age[i] = rng.next() * 200;
      this.cool[i] = rng.next() * 90;
      this.acd[i] = 0;
      this.id[i] = this.nextId++;
      this.parent[i] = 0;
      this.gen[i] = 0;
      this.species[i] = species;
      this.turn[i] = 0; this.thrust[i] = 0.5; this.speed[i] = 0; this.flags[i] = 0;
      this.tThreat[i] = this.tPrey[i] = this.tMate[i] = -1;
      this.lineage.add({
        id: this.id[i], parent: 0, gen: 0, species, born: this.time, died: -1, kids: 0,
        size: this.size[i], diet: this.diet[i], hue: genes[g + G_HUE],
      });
      this.count++;
      placed++;
      if (hunter) {
        if (pack > 0) pack--;
        else { cx = x; cy = y; cz = z; pack = 5; }
      }
    }
    return placed;
  }

  private cellTemp(c: number, season: number): number {
    const w = this.world;
    const e = w.elev[c] > 0 ? w.elev[c] : 0;
    return w.tempSea[c] + SEASON_TEMP * w.grid.dirs[c * 3 + 1] * season + this.warm - LAPSE * e;
  }

  // ---------- per tick ----------

  step(tick: number, time: number, season: number, sun: ArrayLike<number>): void {
    this.time = time;
    if (tick === 1 || tick % 10 === 0) this.growPlants(season, sun, tick === 1 ? 0 : 1);
    this.hash.build(this.alive, this.px, this.py, this.pz, this.hi);
    const alive = this.alive;
    // hi can grow while we iterate (births); newborns get their first turn next tick.
    const hi = this.hi;
    for (let i = 0; i < hi; i++) {
      if (!alive[i]) continue;
      const phase = (i + tick) & 3;
      if ((phase & 1) === 0) this.think(i, phase === 0);
      this.live(i);
    }
    if (tick % 50 === 0) this.book.cluster(time);
    if (tick % 10 === 0) {
      this.book.recount(time);
      const floor = Math.floor(this.cap * P.IMMIGRATION_FLOOR);
      if (this.count < floor) {
        const sp = this.book.create(0, time);
        const n = this.seedFounders(Math.max(20, floor - this.count), sp.id);
        this.immigrations += n;
        this.events.push({ kind: 'immigration', time, subject: sp.id, other: n, x: 0, y: 0, z: 0 });
      }
    }
  }

  private growPlants(season: number, sun: ArrayLike<number>, dt: number): void {
    const { grid, land, fertility } = this.world;
    const soil = this.weather.soil;
    const plant = this.plant, meat = this.meat, temp = this.tempNow;
    const dirs = grid.dirs;
    const sx = sun[0], sy = sun[1], sz = sun[2];
    const decay = 1 - P.MEAT_DECAY * dt;
    for (let c = 0; c < grid.count; c++) {
      const t = (temp[c] = this.cellTemp(c, season));
      if (!land[c]) continue;
      meat[c] *= decay;
      const K = fertility[c] * (0.45 + 0.55 * soil[c]);
      let p = plant[c];
      if (K < 0.02) { plant[c] = p * (1 - 0.05 * dt); continue; }
      const mu = dirs[c * 3] * sx + dirs[c * 3 + 1] * sy + dirs[c * 3 + 2] * sz;
      const light = smoothstep(-0.1, 0.3, mu);
      const g = P.GROWTH * (1 - P.DUST_DARK * this.dust) * (0.25 + 0.75 * light) * smoothstep(0.08, 0.3, t);
      p += dt * g * (p + P.PLANT_SEED * K) * (1 - p / K);
      p *= 1 - P.DUST_WILT * this.dust * dt;
      plant[c] = p < 0 ? 0 : p;
    }
  }

  /** Edible energy density for agent i at a point, 0..1, weighted by what it can digest. */
  private foodAt(i: number, x: number, y: number, z: number): number {
    const c = dirToCell(x, y, z, SIM_N);
    const m = this.meat[c] / (P.PLANT_E * this.richness * this.world.grid.area[c]);
    return this.plantEff[i] * this.plant[c] + this.meatEff[i] * (m > 1 ? 1 : m);
  }

  private think(i: number, full: boolean): void {
    const px = this.px, py = this.py, pz = this.pz;
    const alive = this.alive, species = this.species, size = this.size, diet = this.diet;
    const x = px[i], y = py[i], z = pz[i];
    const hx = this.hx[i], hy = this.hy[i], hz = this.hz[i];
    // right = heading x up
    const rx = hy * z - hz * y, ry = hz * x - hx * z, rz = hx * y - hy * x;
    const range = this.sense[i];
    const rr = range / R;
    const rr2 = rr * rr;
    const sp = species[i];
    const si = size[i];
    const hunter = diet[i] > P.PRED_DIET;
    const ready = this.energy[i] > this.reproT[i] * this.emax[i] && this.age[i] > P.MATURITY * si && this.cool[i] <= 0;

    let th = -1, pr = -1, ma = -1;
    let thD = rr2, prD = rr2, maD = rr2;
    if (full) {
      const h = this.hash;
      const { nbStart, nbIdx, nbDist, start, order } = h;
      const b = h.bucketOf[i];
      const lim = rr + 2 * h.radMax;
      for (let k = nbStart[b], ke = nbStart[b + 1]; k < ke; k++) {
        if (nbDist[k] > lim) break;
        const c = nbIdx[k];
        for (let q = start[c], qe = start[c + 1]; q < qe; q++) {
          const j = order[q];
          if (j === i || !alive[j]) continue;
          const dx = px[j] - x, dy = py[j] - y, dz = pz[j] - z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= rr2) continue;
          if (species[j] !== sp) {
            if (d2 < thD && diet[j] > P.PRED_DIET && size[j] >= P.PRED_SIZE * si) { thD = d2; th = j; }
            // Prey and mates across deep water are out of reach; chasing them only strands the chaser.
            if (hunter && d2 < prD && si >= P.PRED_SIZE * size[j] && this.reachable(x, y, z, j)) { prD = d2; pr = j; }
          } else if (ready && d2 < maD && this.age[j] > P.MATURITY && this.cool[j] <= 0 && this.reachable(x, y, z, j)) { maD = d2; ma = j; }
        }
      }
      this.tThreat[i] = th; this.tPrey[i] = pr; this.tMate[i] = ma;
    } else {
      // Between full scans, keep tracking the remembered targets.
      th = this.tThreat[i];
      if (th >= 0) {
        const dx = px[th] - x, dy = py[th] - y, dz = pz[th] - z;
        thD = dx * dx + dy * dy + dz * dz;
        if (!alive[th] || species[th] === sp || thD >= rr2 || !(diet[th] > P.PRED_DIET)) th = -1;
      }
      pr = this.tPrey[i];
      if (pr >= 0) {
        const dx = px[pr] - x, dy = py[pr] - y, dz = pz[pr] - z;
        prD = dx * dx + dy * dy + dz * dz;
        if (!alive[pr] || species[pr] === sp || prD >= rr2 || !hunter || si < P.PRED_SIZE * size[pr]) pr = -1;
      }
      ma = this.tMate[i];
      if (ma >= 0) {
        const dx = px[ma] - x, dy = py[ma] - y, dz = pz[ma] - z;
        maD = dx * dx + dy * dy + dz * dz;
        if (!ready || !alive[ma] || species[ma] !== sp || maD >= rr2 || this.cool[ma] > 0 || this.age[ma] <= P.MATURITY) ma = -1;
      }
      this.tThreat[i] = th; this.tPrey[i] = pr; this.tMate[i] = ma;
    }

    // ---- inputs ----
    const s = (range < 6 ? range : 6) / R * 0.7;
    const here = this.foodAt(i, x, y, z);
    const fl = this.foodAt(i, x + (hx - rx) * s, y + (hy - ry) * s, z + (hz - rz) * s);
    const fr = this.foodAt(i, x + (hx + rx) * s, y + (hy + ry) * s, z + (hz + rz) * s);
    inp[0] = clamp(((fl + fr) * 0.5 - here) * 4, -1, 1);
    inp[1] = clamp((fr - fl) * 4, -1, 1);
    inp[2] = here > 1 ? 1 : here;
    for (let k = 3; k < 12; k++) inp[k] = 0;
    if (pr >= 0) this.dirInputs(3, pr, x, y, z, hx, hy, hz, rx, ry, rz, prD, rr);
    if (th >= 0) this.dirInputs(6, th, x, y, z, hx, hy, hz, rx, ry, rz, thD, rr);
    if (ma >= 0) this.dirInputs(9, ma, x, y, z, hx, hy, hz, rx, ry, rz, maD, rr);
    inp[12] = this.energy[i] / this.emax[i];
    // Terrain sense: the lowest ground among four probes (just ahead, further ahead, and ahead to either
    // side). A single far probe steps over narrow inlets and leaves creatures pushing against the shore;
    // the side probes make them follow a coast instead of turning back into it.
    const fe = this.world.fineElev;
    const look = (1.2 + this.speed[i] * 0.5) / R;
    const near = 0.35 / R;
    let ahead = fe[dirToCell(x + hx * near, y + hy * near, z + hz * near, FINE_N)];
    let e2 = fe[dirToCell(x + hx * look, y + hy * look, z + hz * look, FINE_N)];
    if (e2 < ahead) ahead = e2;
    const fx = hx * 0.82 * look, fy = hy * 0.82 * look, fz = hz * 0.82 * look;
    const sx = rx * 0.57 * look, sy = ry * 0.57 * look, sz = rz * 0.57 * look;
    e2 = fe[dirToCell(x + fx - sx, y + fy - sy, z + fz - sz, FINE_N)];
    if (e2 < ahead) ahead = e2;
    e2 = fe[dirToCell(x + fx + sx, y + fy + sy, z + fz + sz, FINE_N)];
    if (e2 < ahead) ahead = e2;
    inp[13] = ahead > 0 ? 1 : ahead > -P.WADE_DEPTH ? 0 : -1;
    const cell = dirToCell(x, y, z, SIM_N);
    inp[14] = clamp((this.tempNow[cell] - this.therm[i]) / P.THERMAL_WIDTH, -1, 1);

    if (i === this.focusSlot) this.focusInputs.set(inp);

    // ---- forward pass ----
    const w = this.brain;
    const o = i * NW;
    for (let h = 0; h < NH; h++) {
      let a = w[o + B1 + h];
      const row = o + W1 + h * NI;
      for (let k = 0; k < NI; k++) a += w[row + k] * inp[k];
      hid[h] = dtanh(a);
    }
    let o0 = w[o + B2], o1 = w[o + B2 + 1];
    for (let h = 0; h < NH; h++) {
      o0 += w[o + W2 + h] * hid[h];
      o1 += w[o + W2 + NH + h] * hid[h];
    }
    this.turn[i] = dtanh(o0) * P.TURN_MAX + (this.rng.next() - 0.5) * 0.5;
    this.thrust[i] = 0.5 + 0.5 * dtanh(o1);
    this.flags[i] = (th >= 0 ? FLAG_FLEEING : 0) | (pr >= 0 ? FLAG_CHASING : 0) | (ready ? FLAG_READY : 0);

    // ---- contact interactions ----
    if (pr >= 0 && this.acd[i] <= 0 && this.energy[i] < P.ATTACK_HUNGER * this.emax[i]) {
      const cd = ((si + size[pr]) * 0.55 + 0.35) / R;
      if (prD < cd * cd) this.attack(i, pr);
    }
    if (ready) {
      let born = false;
      if (ma >= 0) {
        const cd = ((si + size[ma]) * 0.55 + 0.35) / R;
        if (
          maD < cd * cd &&
          this.energy[ma] > P.FATHER_MIN_ENERGY * this.emax[ma] &&
          genomeDist(this.genes, i * NG, this.brain, i * NW, this.genes, ma * NG, this.brain, ma * NW) < P.MATE_T
        ) {
          born = this.spawn(i, ma);
          if (born) this.matings++;
        }
      }
      if (!born) {
        const thr = this.reproT[i] * P.CLONE_FACTOR;
        if (this.energy[i] > (thr < P.CLONE_MAX ? thr : P.CLONE_MAX) * this.emax[i]) {
          if (this.spawn(i, -1)) this.clones++;
        }
      }
    }
  }

  private reachable(x: number, y: number, z: number, j: number): boolean {
    const e = this.world.fineElev[dirToCell((x + this.px[j]) * 0.5, (y + this.py[j]) * 0.5, (z + this.pz[j]) * 0.5, FINE_N)];
    return e > -P.WADE_DEPTH;
  }

  /** Write (fwd, right, proximity) for target j into inputs at `at`. */
  private dirInputs(
    at: number, j: number, x: number, y: number, z: number,
    hx: number, hy: number, hz: number, rx: number, ry: number, rz: number, d2: number, rr: number,
  ): void {
    const dx = this.px[j] - x, dy = this.py[j] - y, dz = this.pz[j] - z;
    const f = dx * hx + dy * hy + dz * hz;
    const r = dx * rx + dy * ry + dz * rz;
    const l = Math.sqrt(f * f + r * r);
    if (l > 1e-9) { inp[at] = f / l; inp[at + 1] = r / l; }
    inp[at + 2] = 1 - Math.sqrt(d2) / rr;
  }

  private attack(i: number, j: number): void {
    this.acd[i] = P.ATTACK_COOLDOWN;
    this.energy[i] -= P.ATTACK_COST * this.mass[i];
    const c0 = dirToCell(this.px[j], this.py[j], this.pz[j], SIM_N);
    // Thick vegetation hides prey. Where grazers are few the plants grow back and shelter them;
    // where grazers are many the land is cropped bare and hunters do well. This damps boom and bust.
    const cover = this.plant[c0] / P.COVER_FULL;
    const p =
      clamp(0.35 + 0.5 * (this.diet[i] - P.PRED_DIET) + 0.4 * (this.size[i] / this.size[j] - 1), 0.05, 0.95) *
      (1 - P.COVER * (cover > 1 ? 1 : cover));
    if (this.rng.next() >= p) return;
    this.acd[i] = P.HANDLING;
    const gain = P.KILL_YIELD * (0.5 * this.energy[j] + 0.9 * this.emax[j]);
    const room = this.emax[i] - this.energy[i];
    const eaten = Math.min(room > 0 ? room : 0, gain * this.meatEff[i]);
    this.energy[i] += eaten;
    const c = dirToCell(this.px[j], this.py[j], this.pz[j], SIM_N);
    this.meat[c] += Math.max(0, gain - eaten) * 0.8;
    this.kills++;
    this.events.push({ kind: 'kill', time: this.time, subject: this.id[i], other: this.id[j], x: this.px[j], y: this.py[j], z: this.pz[j] });
    this.kill(j, 1);
  }

  private kill(j: number, cause: 0 | 1 | 2 | 3): void {
    let e = this.ends.get(this.species[j]);
    if (!e) this.ends.set(this.species[j], (e = [0, 0, 0, 0]));
    e[cause]++;
    this.alive[j] = 0;
    this.count--;
    this.deaths++;
    this.free[this.freeN++] = j;
    this.lineage.markDead(this.id[j], this.time);
  }

  /** Create a child of mother m and optional father f. Mutation always applies, clones included. */
  private spawn(m: number, f: number): boolean {
    if (this.count >= this.cap) { this.capHits++; return false; }
    const c = this.allocSlot();
    if (c < 0) { this.capHits++; return false; }
    const rng = this.rng;
    const genes = this.genes, brain = this.brain;
    const cg = c * NG, mg = m * NG, fg = f * NG;
    const cw = c * NW, mw = m * NW, fw = f * NW;
    // Crossover blends the parents: each gene, and each hidden unit of the brain (its 15 input weights,
    // bias and 2 output weights together), lands at a random point between the two parents' values.
    // Blending keeps an interbreeding population a tight cluster, so separated populations show up
    // as separate clusters.
    for (let k = 0; k < NG; k++) genes[cg + k] = genes[mg + k];
    for (let k = 0; k < NW; k++) brain[cw + k] = brain[mw + k];
    if (f >= 0) {
      for (let k = 0; k < NG; k++) {
        const t = rng.next();
        if (k === G_HUE || k === G_GLOW) {
          let d = genes[fg + k] - genes[mg + k];
          d -= Math.round(d);
          genes[cg + k] = genes[mg + k] + d * t;
        } else genes[cg + k] = genes[mg + k] + (genes[fg + k] - genes[mg + k]) * t;
      }
      for (let h = 0; h < NH; h++) {
        const t = rng.next();
        for (let k = 0; k < NI; k++) {
          const o = W1 + h * NI + k;
          brain[cw + o] += (brain[fw + o] - brain[mw + o]) * t;
        }
        brain[cw + B1 + h] += (brain[fw + B1 + h] - brain[mw + B1 + h]) * t;
        brain[cw + W2 + h] += (brain[fw + W2 + h] - brain[mw + W2 + h]) * t;
        brain[cw + W2 + NH + h] += (brain[fw + W2 + NH + h] - brain[mw + W2 + NH + h]) * t;
      }
      const t = rng.next();
      brain[cw + B2] += (brain[fw + B2] - brain[mw + B2]) * t;
      brain[cw + B2 + 1] += (brain[fw + B2 + 1] - brain[mw + B2 + 1]) * t;
    }
    // Mutation.
    for (let k = 0; k < NG; k++) {
      let v = genes[cg + k] + rng.gauss() * P.GENE_SIGMA * (rng.next() < P.GENE_BIG ? 4 : 1);
      if (k === G_HUE || k === G_GLOW) v -= Math.floor(v);
      else { if (v < 0) v = -v; if (v > 1) v = 2 - v; v = clamp(v, 0, 1); }
      genes[cg + k] = v;
    }
    for (let k = 0; k < NW; k++) {
      const r = rng.next();
      if (r < P.WEIGHT_RESET) brain[cw + k] = rng.gauss() * 0.5;
      else if (r < P.WEIGHT_RATE) brain[cw + k] += rng.gauss() * P.WEIGHT_SIGMA;
    }
    this.decode(c);

    // Place beside the mother, on land.
    const off = (0.5 + this.size[m] * 0.5) / R;
    let x = this.px[m] + (rng.next() - 0.5) * 2 * off;
    let y = this.py[m] + (rng.next() - 0.5) * 2 * off;
    let z = this.pz[m] + (rng.next() - 0.5) * 2 * off;
    const l = 1 / Math.sqrt(x * x + y * y + z * z);
    x *= l; y *= l; z *= l;
    if (this.world.fineElev[dirToCell(x, y, z, FINE_N)] < 0) { x = this.px[m]; y = this.py[m]; z = this.pz[m]; }
    // Rarely a newborn is carried off to other land nearby: how empty islands get founders.
    if (rng.next() < P.RAFT) {
      for (let tries = 0; tries < 12; tries++) {
        const d = (P.RAFT_MIN + rng.next() * (P.RAFT_MAX - P.RAFT_MIN)) / R;
        let ax = rng.next() - 0.5, ay = rng.next() - 0.5, az = rng.next() - 0.5;
        const al = Math.sqrt(ax * ax + ay * ay + az * az);
        if (al < 1e-3) continue;
        let qx = this.px[m] + (ax / al) * d, qy = this.py[m] + (ay / al) * d, qz = this.pz[m] + (az / al) * d;
        const ql = 1 / Math.sqrt(qx * qx + qy * qy + qz * qz);
        qx *= ql; qy *= ql; qz *= ql;
        if (this.world.fineElev[dirToCell(qx, qy, qz, FINE_N)] > 0.05) { x = qx; y = qy; z = qz; this.rafts++; break; }
      }
    }
    this.px[c] = x; this.py[c] = y; this.pz[c] = z;
    this.randomHeading(c);

    let invest = P.INVEST * this.emax[c];
    const afford = (this.energy[m] * 0.8) / P.BIRTH_OVERHEAD;
    if (invest > afford) invest = afford;
    this.energy[m] -= invest * P.BIRTH_OVERHEAD;
    this.energy[c] = invest;
    this.cool[m] = P.MOTHER_COOLDOWN * this.size[m] * (1 + P.CARNIVORE_SLOWDOWN * this.diet[m]);
    if (f >= 0) this.cool[f] = P.FATHER_COOLDOWN;

    this.alive[c] = 1;
    this.age[c] = 0;
    this.cool[c] = 0;
    this.acd[c] = 0;
    this.id[c] = this.nextId++;
    this.parent[c] = this.id[m];
    this.gen[c] = this.gen[m] + 1;
    this.species[c] = this.species[m];
    this.turn[c] = 0; this.thrust[c] = 0.5; this.speed[c] = 0; this.flags[c] = 0;
    this.tThreat[c] = this.tPrey[c] = this.tMate[c] = -1;
    this.lineage.add({
      id: this.id[c], parent: this.id[m], gen: this.gen[c], species: this.species[c], born: this.time, died: -1,
      kids: 0, size: this.size[c], diet: this.diet[c], hue: genes[cg + G_HUE],
    });
    this.count++;
    this.births++;
    return true;
  }

  /** Move, eat, pay costs, age, and die if spent. */
  private live(i: number): void {
    const dt = DT;
    let x = this.px[i], y = this.py[i], z = this.pz[i];
    let hx = this.hx[i], hy = this.hy[i], hz = this.hz[i];
    // Turn towards the right-hand tangent.
    const tr = this.turn[i] * dt;
    const rx = hy * z - hz * y, ry = hz * x - hx * z, rz = hx * y - hy * x;
    hx += rx * tr; hy += ry * tr; hz += rz * tr;
    let l = 1 / Math.sqrt(hx * hx + hy * hy + hz * hz);
    hx *= l; hy *= l; hz *= l;

    let v = this.thrust[i] * this.vmax[i];
    let wade = 1;
    let step = (v * dt) / R;
    let nx = x + hx * step, ny = y + hy * step, nz = z + hz * step;
    const e = this.world.fineElev[dirToCell(nx, ny, nz, FINE_N)];
    if (e < -P.WADE_DEPTH) {
      v = 0; // deep water blocks the way
    } else {
      if (e < 0) {
        v *= 0.5;
        wade = P.WADE_COST;
        step = (v * dt) / R;
        nx = x + hx * step; ny = y + hy * step; nz = z + hz * step;
      }
      l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      x = nx * l; y = ny * l; z = nz * l;
      const d = hx * x + hy * y + hz * z;
      hx -= d * x; hy -= d * y; hz -= d * z;
      l = 1 / Math.sqrt(hx * hx + hy * hy + hz * hz);
      hx *= l; hy *= l; hz *= l;
    }
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.hx[i] = hx; this.hy[i] = hy; this.hz[i] = hz;
    this.speed[i] = v;

    const c = dirToCell(x, y, z, SIM_N);
    let E = this.energy[i];
    const emax = this.emax[i];
    const m = this.mass[i];
    let eating = 0;
    // Graze plants and carrion in this cell; moving fast makes for poor grazing.
    const room = emax - E;
    if (room > 0) {
      const slow = 1 - 0.5 * this.thrust[i];
      const area = this.world.grid.area[c];
      const pe = this.plantEff[i];
      const p = this.plant[c];
      if (pe > 0.02 && p > 0.005) {
        const cellE = P.PLANT_E * this.richness * area;
        const ds = this.genes[i * NG + G_SIZE] - this.sizeOpt[c];
        const fit = 1 - P.SIZE_NICHE * ds * ds;
        let bite = P.BITE * m * dt * slow * (p / (p + P.BITE_HALF)) * (fit > 0.2 ? fit : 0.2);
        const avail = p * cellE;
        if (bite > avail) bite = avail;
        if (bite * pe > room) bite = room / pe;
        this.plant[c] = p - bite / cellE;
        E += bite * pe;
        if (bite > 0) eating = FLAG_EATING;
      }
      const me = this.meatEff[i];
      const mt = this.meat[c];
      if (me > 0.02 && mt > 0.05) {
        let bite = P.MEAT_BITE * m * dt * slow;
        if (bite > mt) bite = mt;
        const r2 = emax - E;
        if (bite * me > r2) bite = r2 > 0 ? r2 / me : 0;
        this.meat[c] = mt - bite;
        E += bite * me;
        if (bite > 0) eating = FLAG_EATING;
      }
    }
    this.flags[i] = (this.flags[i] & ~FLAG_EATING) | eating;

    const dT = (this.tempNow[c] - this.therm[i]) / P.THERMAL_WIDTH;
    let tm = P.THERMAL * dT * dT;
    if (tm > P.THERMAL_MAX) tm = P.THERMAL_MAX;
    const age = this.age[i];
    const sen = age > P.SENESCENCE_START ? 1 + (age - P.SENESCENCE_START) / P.SENESCENCE_SPAN : 1;
    E -= (this.basal[i] * (1 + tm) * sen + P.MOVE * m * v * v * wade + this.senseCost[i]) * dt;
    this.energy[i] = E;
    this.age[i] = age + dt;
    this.cool[i] -= dt;
    this.acd[i] -= dt;
    if (E <= 0 || age > P.MAX_AGE) {
      this.meat[c] += P.CARCASS * emax;
      this.kill(i, age > P.MAX_AGE || sen > 1.9 ? 3 : tm > 1 ? 2 : 0);
    }
  }
}
