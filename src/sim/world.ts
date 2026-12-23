import { FINE_N, LAPSE, R, SIM_N } from './constants';
import { CubeGrid, dirToCell, faceDir, faceVec } from './cubegrid';
import { clamp, dcos, pow125, pow15, smoothstep } from './math';
import { Simplex } from './noise';
import { Rng } from './rng';

const LAND_FRACTION = 0.4;

/** Seeded terrain function: unit direction -> elevation in world units (negative under the sea). */
export class Terrain {
  private nW: Simplex;
  private nC: Simplex;
  private nR: Simplex;
  private nD: Simplex;
  sea = 0;
  private qx = 0;
  private qy = 0;
  private qz = 0;

  constructor(rng: Rng) {
    this.nW = new Simplex(rng);
    this.nC = new Simplex(rng);
    this.nR = new Simplex(rng);
    this.nD = new Simplex(rng);
  }

  raw(x: number, y: number, z: number): number {
    const w = this.nW;
    const f = 1.3;
    const wx = w.fbm(x * f + 11.3, y * f + 4.7, z * f - 7.1, 2);
    const wy = w.fbm(x * f - 5.2, y * f + 19.1, z * f + 3.3, 2);
    const wz = w.fbm(x * f + 8.8, y * f - 13.4, z * f + 17.9, 2);
    const qx = (this.qx = x + 0.38 * wx);
    const qy = (this.qy = y + 0.38 * wy);
    const qz = (this.qz = z + 0.38 * wz);
    return this.nC.fbm(qx * 1.15, qy * 1.15, qz * 1.15, 5);
  }

  elev(x: number, y: number, z: number): number {
    const u = (this.raw(x, y, z) - this.sea) / 0.35;
    if (u <= 0) {
      const d = -u;
      return -(0.3 * smoothstep(0, 0.12, d) + 2.9 * smoothstep(0.08, 1.0, d));
    }
    let e = 0.04 + 1.15 * pow125(u > 1.6 ? 1.6 : u);
    const m = smoothstep(0.1, 0.75, u);
    if (m > 0) {
      const r = this.nR.ridged(this.qx * 3.1, this.qy * 3.1, this.qz * 3.1, 4);
      e += 2.8 * r * r * m;
    }
    e += 0.16 * this.nD.fbm(x * 9, y * 9, z * 9, 5) * smoothstep(0.02, 0.3, u);
    return e < 0.01 ? 0.01 : e > 4.2 ? 4.2 : e;
  }
}

export interface World {
  seed: number;
  terrain: Terrain;
  grid: CubeGrid;
  /** Elevation per sim cell. */
  elev: Float32Array;
  land: Uint8Array;
  /** Annual mean temperature at sea level, 0 cold .. 1 hot. */
  tempSea: Float32Array;
  /** Climatic moisture 0..1. */
  moist: Float32Array;
  /** Plant growth potential 0..1. */
  fertility: Float32Array;
  /** Elevation on the finer lookup grid (FINE_N per face). */
  fineElev: Float32Array;
  landArea: number;
}

const RING = [1, 0, 0.7071, 0.7071, 0, 1, -0.7071, 0.7071, -1, 0, -0.7071, -0.7071, 0, -1, 0.7071, -0.7071];

export function generateWorld(seed: number): World {
  const rng = new Rng(seed);
  const terrain = new Terrain(rng);
  const nM = new Simplex(rng);
  const nT = new Simplex(rng);

  // Sea level from an area-weighted quantile so the land fraction is the same for every seed.
  const coarse = new CubeGrid(40);
  const raw = new Float32Array(coarse.count);
  const order = new Uint32Array(coarse.count);
  let total = 0;
  for (let c = 0; c < coarse.count; c++) {
    raw[c] = terrain.raw(coarse.dirs[c * 3], coarse.dirs[c * 3 + 1], coarse.dirs[c * 3 + 2]);
    order[c] = c;
    total += coarse.area[c];
  }
  order.sort((p, q) => raw[p] - raw[q] || p - q);
  let acc = 0;
  for (let k = 0; k < order.length; k++) {
    acc += coarse.area[order[k]];
    if (acc >= total * (1 - LAND_FRACTION)) {
      terrain.sea = raw[order[k]];
      break;
    }
  }

  const fine = new CubeGrid(FINE_N);
  const fineElev = new Float32Array(fine.count);
  for (let c = 0; c < fine.count; c++) {
    fineElev[c] = terrain.elev(fine.dirs[c * 3], fine.dirs[c * 3 + 1], fine.dirs[c * 3 + 2]);
  }

  const grid = new CubeGrid(SIM_N);
  const n = grid.count;
  const elev = new Float32Array(n);
  const land = new Uint8Array(n);
  const tempSea = new Float32Array(n);
  const moist = new Float32Array(n);
  const fertility = new Float32Array(n);
  const k = FINE_N / SIM_N;
  let landArea = 0;
  for (let f = 0; f < 6; f++) {
    for (let j = 0; j < SIM_N; j++) {
      for (let i = 0; i < SIM_N; i++) {
        let s = 0;
        for (let jj = 0; jj < k; jj++)
          for (let ii = 0; ii < k; ii++) s += fineElev[f * FINE_N * FINE_N + (j * k + jj) * FINE_N + i * k + ii];
        const c = f * SIM_N * SIM_N + j * SIM_N + i;
        elev[c] = s / (k * k);
        land[c] = elev[c] > 0 ? 1 : 0;
        if (land[c]) landArea += grid.area[c];
      }
    }
  }

  for (let c = 0; c < n; c++) {
    const x = grid.dirs[c * 3], y = grid.dirs[c * 3 + 1], z = grid.dirs[c * 3 + 2];
    const ay = y < 0 ? -y : y;
    tempSea[c] = clamp(1.03 - pow15(ay) + 0.06 * nT.fbm(x * 1.8, y * 1.8, z * 1.8, 2), 0, 1);

    // Tangent basis for ring samples.
    let tx: number, ty: number, tz: number;
    if (ay < 0.9) { tx = z; ty = 0; tz = -x; } else { tx = 0; ty = -z; tz = y; }
    const tl = 1 / Math.sqrt(tx * tx + ty * ty + tz * tz);
    tx *= tl; ty *= tl; tz *= tl;
    const bx = y * tz - z * ty, by = z * tx - x * tz, bz = x * ty - y * tx;
    let ocean = 0;
    for (let ring = 0; ring < 2; ring++) {
      const d = (ring === 0 ? 6 : 14) / R;
      for (let a = 0; a < 8; a++) {
        const ca = RING[a * 2] * d, sa = RING[a * 2 + 1] * d;
        const px = x + tx * ca + bx * sa, py = y + ty * ca + by * sa, pz = z + tz * ca + bz * sa;
        if (fineElev[dirToCell(px, py, pz, FINE_N)] < 0) ocean++;
      }
    }
    const oceanFrac = ocean / 16;
    const band = 0.55 + 0.25 * dcos(ay * 7.0);
    const nz = nM.fbm(x * 2.1, y * 2.1, z * 2.1, 3);
    const e = elev[c] > 0 ? elev[c] : 0;
    const m = clamp(0.6 * band + 0.4 * (0.5 + 0.75 * nz) + 0.24 * (oceanFrac - 0.45) - 0.05 * (e > 1 ? e - 1 : 0), 0, 1);
    moist[c] = m;
    if (land[c]) {
      const T = tempSea[c] - LAPSE * e;
      const mm = m * (1.6 - 0.6 * m);
      fertility[c] = clamp(
        mm * smoothstep(0.1, 0.34, T) * (1 - 0.55 * smoothstep(0.72, 1, T) * (1 - m)) * (1 - smoothstep(2.0, 3.4, e)),
        0,
        1,
      );
    }
  }

  return { seed, terrain, grid, elev, land, tempSea, moist, fertility, fineElev, landArea };
}

/**
 * Render height field: 6 * HN * HN texels of (nx, ny, nz, elevation).
 * Each face is evaluated on a one-texel padded grid so normals are seamless across face edges.
 */
export function renderHeight(terrain: Terrain, HN: number): Float32Array {
  const out = new Float32Array(6 * HN * HN * 4);
  const P = HN + 2;
  const pos = new Float32Array(P * P * 3);
  const el = new Float32Array(P * P);
  const v = [0, 0, 0];
  for (let f = 0; f < 6; f++) {
    for (let j = 0; j < P; j++) {
      for (let i = 0; i < P; i++) {
        const a = (2 * (i - 0.5)) / HN - 1;
        const b = (2 * (j - 0.5)) / HN - 1;
        faceDir(f, a, b, v, 0);
        const e = terrain.elev(v[0], v[1], v[2]);
        const r = R + e;
        const o = j * P + i;
        el[o] = e;
        pos[o * 3] = v[0] * r;
        pos[o * 3 + 1] = v[1] * r;
        pos[o * 3 + 2] = v[2] * r;
      }
    }
    for (let j = 0; j < HN; j++) {
      for (let i = 0; i < HN; i++) {
        const o = (j + 1) * P + (i + 1);
        const l = (o - 1) * 3, r = (o + 1) * 3, d = (o - P) * 3, u = (o + P) * 3;
        const ax = pos[r] - pos[l], ay = pos[r + 1] - pos[l + 1], az = pos[r + 2] - pos[l + 2];
        const bx = pos[u] - pos[d], by = pos[u + 1] - pos[d + 1], bz = pos[u + 2] - pos[d + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const dot = nx * pos[o * 3] + ny * pos[o * 3 + 1] + nz * pos[o * 3 + 2];
        const inv = (dot < 0 ? -1 : 1) / Math.sqrt(nx * nx + ny * ny + nz * nz);
        nx *= inv; ny *= inv; nz *= inv;
        const t = (f * HN * HN + j * HN + i) * 4;
        out[t] = nx;
        out[t + 1] = ny;
        out[t + 2] = nz;
        out[t + 3] = el[o];
      }
    }
  }
  return out;
}

export { faceVec };
