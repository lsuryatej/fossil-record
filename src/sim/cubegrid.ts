// Cube-sphere grid in GL cubemap order and orientation:
// faces +X, -X, +Y, -Y, +Z, -Z; texel (i, j) -> a = 2(i+.5)/N - 1, b = 2(j+.5)/N - 1.
import { R } from './constants';

/** Unnormalised direction for face coordinates (a, b). */
export function faceVec(f: number, a: number, b: number, out: Float32Array | number[], o = 0): void {
  let x: number, y: number, z: number;
  switch (f) {
    case 0: x = 1; y = -b; z = -a; break;
    case 1: x = -1; y = -b; z = a; break;
    case 2: x = a; y = 1; z = b; break;
    case 3: x = a; y = -1; z = -b; break;
    case 4: x = a; y = -b; z = 1; break;
    default: x = -a; y = -b; z = -1; break;
  }
  out[o] = x;
  out[o + 1] = y;
  out[o + 2] = z;
}

export function faceDir(f: number, a: number, b: number, out: Float32Array | number[], o = 0): void {
  faceVec(f, a, b, out, o);
  const x = out[o], y = out[o + 1], z = out[o + 2];
  const inv = 1 / Math.sqrt(x * x + y * y + z * z);
  out[o] = x * inv;
  out[o + 1] = y * inv;
  out[o + 2] = z * inv;
}

/** Result slot for dirToFace. */
export const fuv = { f: 0, a: 0, b: 0 };

export function dirToFace(x: number, y: number, z: number): void {
  const ax = x < 0 ? -x : x, ay = y < 0 ? -y : y, az = z < 0 ? -z : z;
  if (ax >= ay && ax >= az) {
    if (x > 0) { fuv.f = 0; fuv.a = -z / ax; fuv.b = -y / ax; }
    else { fuv.f = 1; fuv.a = z / ax; fuv.b = -y / ax; }
  } else if (ay >= az) {
    if (y > 0) { fuv.f = 2; fuv.a = x / ay; fuv.b = z / ay; }
    else { fuv.f = 3; fuv.a = x / ay; fuv.b = -z / ay; }
  } else {
    if (z > 0) { fuv.f = 4; fuv.a = x / az; fuv.b = -y / az; }
    else { fuv.f = 5; fuv.a = -x / az; fuv.b = -y / az; }
  }
}

export function dirToCell(x: number, y: number, z: number, N: number): number {
  dirToFace(x, y, z);
  let i = Math.floor((fuv.a + 1) * 0.5 * N);
  let j = Math.floor((fuv.b + 1) * 0.5 * N);
  if (i < 0) i = 0; else if (i >= N) i = N - 1;
  if (j < 0) j = 0; else if (j >= N) j = N - 1;
  return fuv.f * N * N + j * N + i;
}

/** Result slots for bilinear lookups (clamped at face edges). */
export const bil = { i00: 0, i10: 0, i01: 0, i11: 0, w00: 0, w10: 0, w01: 0, w11: 0 };

export function dirToBilinear(x: number, y: number, z: number, N: number): void {
  dirToFace(x, y, z);
  const fx = (fuv.a + 1) * 0.5 * N - 0.5;
  const fy = (fuv.b + 1) * 0.5 * N - 0.5;
  let i0 = Math.floor(fx), j0 = Math.floor(fy);
  let tx = fx - i0, ty = fy - j0;
  let i1 = i0 + 1, j1 = j0 + 1;
  if (i0 < 0) { i0 = 0; tx = 0; }
  if (j0 < 0) { j0 = 0; ty = 0; }
  if (i1 >= N) { i1 = N - 1; }
  if (j1 >= N) { j1 = N - 1; }
  if (i0 >= N) i0 = N - 1;
  if (j0 >= N) j0 = N - 1;
  const base = fuv.f * N * N;
  bil.i00 = base + j0 * N + i0;
  bil.i10 = base + j0 * N + i1;
  bil.i01 = base + j1 * N + i0;
  bil.i11 = base + j1 * N + i1;
  bil.w00 = (1 - tx) * (1 - ty);
  bil.w10 = tx * (1 - ty);
  bil.w01 = (1 - tx) * ty;
  bil.w11 = tx * ty;
}

export function sampleBilinear(field: Float32Array, x: number, y: number, z: number, N: number): number {
  dirToBilinear(x, y, z, N);
  return field[bil.i00] * bil.w00 + field[bil.i10] * bil.w10 + field[bil.i01] * bil.w01 + field[bil.i11] * bil.w11;
}

export class CubeGrid {
  readonly N: number;
  readonly count: number;
  /** Unit direction of each cell centre. */
  readonly dirs: Float32Array;
  /** Surface area of each cell in world units squared. */
  readonly area: Float32Array;

  constructor(N: number) {
    this.N = N;
    this.count = 6 * N * N;
    this.dirs = new Float32Array(this.count * 3);
    this.area = new Float32Array(this.count);
    const cellA = (2 / N) * (2 / N) * R * R;
    for (let f = 0; f < 6; f++) {
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const a = (2 * (i + 0.5)) / N - 1;
          const b = (2 * (j + 0.5)) / N - 1;
          const c = f * N * N + j * N + i;
          faceDir(f, a, b, this.dirs, c * 3);
          const q = 1 + a * a + b * b;
          this.area[c] = cellA / (q * Math.sqrt(q));
        }
      }
    }
  }
}
