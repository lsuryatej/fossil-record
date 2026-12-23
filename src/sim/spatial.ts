import { FINE_N, HASH_N, R } from './constants';
import { CubeGrid, dirToFace, fuv } from './cubegrid';

const NB = 6 * HASH_N * HASH_N;
const MAX_RANGE = 20;

/** Bucket index for a direction. A cubic warp evens out bucket areas across each cube face. */
export function hashCell(x: number, y: number, z: number): number {
  dirToFace(x, y, z);
  const a = fuv.a, b = fuv.b;
  const u = a * (1.273 - 0.273 * a * a);
  const v = b * (1.273 - 0.273 * b * b);
  let i = Math.floor((u + 1) * 0.5 * HASH_N);
  let j = Math.floor((v + 1) * 0.5 * HASH_N);
  if (i < 0) i = 0; else if (i >= HASH_N) i = HASH_N - 1;
  if (j < 0) j = 0; else if (j >= HASH_N) j = HASH_N - 1;
  return fuv.f * HASH_N * HASH_N + j * HASH_N + i;
}

/**
 * Spatial hash on the cube-sphere. Built by counting sort over agent slots, so agents in a bucket are in
 * ascending slot order. Each bucket has a precomputed list of neighbour buckets sorted by centre distance
 * (ties by index). Queries walk that list in order, which fixes the iteration order for a given state.
 */
export class SpatialHash {
  readonly start = new Int32Array(NB + 1);
  private cursor = new Int32Array(NB);
  readonly order: Int32Array;
  readonly bucketOf: Int32Array;
  readonly nbStart = new Int32Array(NB + 1);
  readonly nbIdx: Uint16Array;
  /** Centre-to-centre chord distance (unit sphere) per neighbour entry. */
  readonly nbDist: Float32Array;
  /** Largest bucket radius as a chord on the unit sphere. */
  readonly radMax: number;

  constructor(cap: number) {
    this.order = new Int32Array(cap);
    this.bucketOf = new Int32Array(cap);
    // Bucket centres and radii from a fine sampling of the sphere.
    const fine = new CubeGrid(FINE_N);
    const cx = new Float64Array(NB), cy = new Float64Array(NB), cz = new Float64Array(NB);
    const owner = new Int32Array(fine.count);
    for (let s = 0; s < fine.count; s++) {
      const b = hashCell(fine.dirs[s * 3], fine.dirs[s * 3 + 1], fine.dirs[s * 3 + 2]);
      owner[s] = b;
      cx[b] += fine.dirs[s * 3]; cy[b] += fine.dirs[s * 3 + 1]; cz[b] += fine.dirs[s * 3 + 2];
    }
    for (let b = 0; b < NB; b++) {
      const l = Math.sqrt(cx[b] * cx[b] + cy[b] * cy[b] + cz[b] * cz[b]) || 1;
      cx[b] /= l; cy[b] /= l; cz[b] /= l;
    }
    let rad = 0;
    for (let s = 0; s < fine.count; s++) {
      const b = owner[s];
      const dx = fine.dirs[s * 3] - cx[b], dy = fine.dirs[s * 3 + 1] - cy[b], dz = fine.dirs[s * 3 + 2] - cz[b];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > rad) rad = d;
    }
    this.radMax = rad + 1.0 / R; // margin of about one fine cell

    const lim = MAX_RANGE / R + 2 * this.radMax + 1e-6;
    const lim2 = lim * lim;
    const idx: number[] = [];
    const dist: number[] = [];
    const tmp: number[] = [];
    const td = new Float32Array(NB);
    for (let b = 0; b < NB; b++) {
      tmp.length = 0;
      const bx = cx[b], by = cy[b], bz = cz[b];
      for (let c = 0; c < NB; c++) {
        const dx = cx[c] - bx, dy = cy[c] - by, dz = cz[c] - bz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 <= lim2) { td[c] = Math.sqrt(d2); tmp.push(c); }
      }
      tmp.sort((p, q) => td[p] - td[q] || p - q);
      this.nbStart[b] = idx.length;
      for (const c of tmp) { idx.push(c); dist.push(td[c]); }
    }
    this.nbStart[NB] = idx.length;
    this.nbIdx = Uint16Array.from(idx);
    this.nbDist = Float32Array.from(dist);
  }

  build(alive: Uint8Array, px: Float32Array, py: Float32Array, pz: Float32Array, hi: number): void {
    const start = this.start, cursor = this.cursor, bucketOf = this.bucketOf, order = this.order;
    start.fill(0);
    for (let i = 0; i < hi; i++) {
      if (!alive[i]) continue;
      const b = hashCell(px[i], py[i], pz[i]);
      bucketOf[i] = b;
      start[b + 1]++;
    }
    for (let b = 0; b < NB; b++) {
      start[b + 1] += start[b];
      cursor[b] = start[b];
    }
    for (let i = 0; i < hi; i++) {
      if (alive[i]) order[cursor[bucketOf[i]]++] = i;
    }
  }
}
