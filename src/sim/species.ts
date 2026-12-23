import type { Eco } from './eco';
import { G_DIET, G_SENSE, G_SIZE, G_SPEED, G_THERM, NG, NW, genomeDist } from './genome';
import { P } from './params';

export interface SpeciesRec {
  id: number;
  parent: number;
  born: number;
  extinct: number; // sim time, -1 while alive
  count: number;
  peak: number;
  /** Palette position 0..1, assigned once at creation. */
  hue: number;
  // Mean genes of living members (normalised 0..1).
  size: number;
  speed: number;
  sense: number;
  diet: number;
  therm: number;
}

/**
 * Species are lineage clusters. A child inherits its mother's species; a species divides when its
 * members fall into two groups whose centroids are further apart than SPLIT_T in genome distance,
 * the same metric that gates mating.
 */
export class SpeciesBook {
  readonly list: SpeciesRec[] = [];
  readonly byId = new Map<number, SpeciesRec>();
  private nextId = 1;
  private ga = new Float32Array(NG);
  private wa = new Float32Array(NW);
  private gb = new Float32Array(NG);
  private wb = new Float32Array(NW);
  private side: Uint8Array;

  constructor(private eco: Eco) {
    this.side = new Uint8Array(eco.cap);
  }

  create(parent: number, time: number): SpeciesRec {
    const id = this.nextId++;
    const rec: SpeciesRec = {
      id, parent, born: time, extinct: -1, count: 0, peak: 0,
      hue: (0.08 + id * 0.61803398875) % 1,
      size: 0, speed: 0, sense: 0, diet: 0, therm: 0,
    };
    this.list.push(rec);
    this.byId.set(id, rec);
    return rec;
  }

  /** For saved worlds. */
  dump(): { next: number; list: SpeciesRec[] } { return { next: this.nextId, list: this.list }; }
  restore(d: { next: number; list: SpeciesRec[] }): void {
    this.nextId = d.next;
    this.list.length = 0;
    this.byId.clear();
    for (const s of d.list) { const r = { ...s }; this.list.push(r); this.byId.set(r.id, r); }
  }

  private members(): Map<number, number[]> {
    const eco = this.eco;
    const groups = new Map<number, number[]>();
    for (let i = 0; i < eco.hi; i++) {
      if (!eco.alive[i]) continue;
      let g = groups.get(eco.species[i]);
      if (!g) groups.set(eco.species[i], (g = []));
      g.push(i);
    }
    return groups;
  }

  /** Refresh counts and mean genes; record extinctions. */
  recount(time: number): void {
    const eco = this.eco;
    for (const s of this.list) {
      if (s.extinct < 0) { s.count = 0; s.size = s.speed = s.sense = s.diet = s.therm = 0; }
    }
    const genes = eco.genes;
    for (let i = 0; i < eco.hi; i++) {
      if (!eco.alive[i]) continue;
      const s = this.byId.get(eco.species[i]);
      if (!s) continue;
      const g = i * NG;
      s.count++;
      s.size += genes[g + G_SIZE]; s.speed += genes[g + G_SPEED]; s.sense += genes[g + G_SENSE];
      s.diet += genes[g + G_DIET]; s.therm += genes[g + G_THERM];
    }
    for (const s of this.list) {
      if (s.extinct >= 0) continue;
      if (s.count === 0) {
        s.extinct = time;
        eco.events.push({ kind: 'extinction', time, subject: s.id, other: 0, x: 0, y: 0, z: 0 });
        continue;
      }
      const k = 1 / s.count;
      s.size *= k; s.speed *= k; s.sense *= k; s.diet *= k; s.therm *= k;
      if (s.count > s.peak) s.peak = s.count;
    }
  }

  private dist(i: number, g: Float32Array, w: Float32Array): number {
    return genomeDist(this.eco.genes, i * NG, this.eco.brain, i * NW, g, 0, w, 0);
  }

  private mean(ms: number[], which: number, g: Float32Array, w: Float32Array): number {
    const eco = this.eco;
    g.fill(0);
    w.fill(0);
    let n = 0;
    for (const i of ms) {
      if (which >= 0 && this.side[i] !== which) continue;
      n++;
      const go = i * NG, wo = i * NW;
      for (let k = 0; k < NG; k++) g[k] += eco.genes[go + k];
      for (let k = 0; k < NW; k++) w[k] += eco.brain[wo + k];
    }
    if (n > 0) {
      for (let k = 0; k < NG; k++) g[k] /= n;
      for (let k = 0; k < NW; k++) w[k] /= n;
    }
    return n;
  }

  /** Two-means over a species' members. Leaves the assignment in `side` and centroids in ga/gb. */
  private bisect(ms: number[]): { na: number; nb: number; sep: number; within: number } {
    const eco = this.eco;
    const { ga, wa, gb, wb, side } = this;
    // Seeds: the member furthest from the centroid, then the member furthest from that one.
    this.mean(ms, -1, ga, wa);
    let a = ms[0], best = -1;
    for (const i of ms) { const d = this.dist(i, ga, wa); if (d > best) { best = d; a = i; } }
    ga.set(eco.genes.subarray(a * NG, a * NG + NG));
    wa.set(eco.brain.subarray(a * NW, a * NW + NW));
    let b = ms[0];
    best = -1;
    for (const i of ms) { const d = this.dist(i, ga, wa); if (d > best) { best = d; b = i; } }
    gb.set(eco.genes.subarray(b * NG, b * NG + NG));
    wb.set(eco.brain.subarray(b * NW, b * NW + NW));
    let na = 0, nb = 0, within = 0;
    for (let it = 0; it < 4; it++) {
      within = 0;
      for (const i of ms) {
        const da = this.dist(i, ga, wa), db = this.dist(i, gb, wb);
        side[i] = da <= db ? 0 : 1;
        within += da <= db ? da : db;
      }
      na = this.mean(ms, 0, ga, wa);
      nb = this.mean(ms, 1, gb, wb);
      if (na === 0 || nb === 0) break;
    }
    const sep = na && nb ? genomeDist(ga, 0, wa, 0, gb, 0, wb, 0) : 0;
    return { na, nb, sep, within: within / ms.length };
  }

  /** Diagnostic: bisection statistics for every species large enough to split. */
  probe(): { id: number; n: number; na: number; nb: number; sep: number; within: number }[] {
    const out = [];
    for (const [sid, ms] of this.members()) {
      if (ms.length < 2 * P.SPLIT_MIN) continue;
      out.push({ id: sid, n: ms.length, ...this.bisect(ms) });
    }
    return out;
  }

  /** Test every species for a split. */
  cluster(time: number): void {
    const eco = this.eco;
    const side = this.side;
    for (const [sid, ms] of this.members()) {
      const n = ms.length;
      if (n < 2 * P.SPLIT_MIN) continue;
      const { na, nb, sep, within } = this.bisect(ms);
      const small = na < nb ? na : nb;
      if (small < P.SPLIT_MIN || small < n * P.SPLIT_FRACTION) continue;
      if (sep <= P.SPLIT_T || within > P.SPLIT_TIGHT * sep) continue;
      // The smaller group founds the new species.
      const moved = na < nb ? 0 : 1;
      const rec = this.create(sid, time);
      let any = -1;
      for (const i of ms) {
        if (side[i] !== moved) continue;
        eco.species[i] = rec.id;
        any = i;
      }
      eco.events.push({
        kind: 'speciation', time, subject: rec.id, other: sid,
        x: any >= 0 ? eco.px[any] : 0, y: any >= 0 ? eco.py[any] : 0, z: any >= 0 ? eco.pz[any] : 0,
      });
    }
  }
}
