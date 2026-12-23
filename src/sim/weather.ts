import { DT, LAPSE, R, SEASON_TEMP, SIM_N, WEATHER_EVERY } from './constants';
import { bil, dirToBilinear } from './cubegrid';
import { clamp, dcos, smoothstep } from './math';
import { Simplex } from './noise';
import { Rng } from './rng';
import type { World } from './world';

const W_DT = WEATHER_EVERY * DT;
const WIND = 0.6; // zonal wind, units per second

/** Humidity advected by a fixed wind field; rains out over land and feeds soil moisture. */
export class Weather {
  q: Float32Array;
  private q2: Float32Array;
  readonly cloud: Float32Array;
  readonly soil: Float32Array;
  private gi: Int32Array;
  private gw: Float32Array;
  private conv: Simplex;

  constructor(private world: World, rng: Rng) {
    const n = world.grid.count;
    this.q = new Float32Array(n);
    this.q2 = new Float32Array(n);
    this.cloud = new Float32Array(n);
    this.soil = new Float32Array(n);
    this.gi = new Int32Array(n * 4);
    this.gw = new Float32Array(n * 4);
    this.conv = new Simplex(rng);
    const wn = new Simplex(rng);
    const dirs = world.grid.dirs;
    const eps = 0.02;
    for (let c = 0; c < n; c++) {
      const x = dirs[c * 3], y = dirs[c * 3 + 1], z = dirs[c * 3 + 2];
      const ay = y < 0 ? -y : y;
      // Zonal bands: easterly trades, mid-latitude westerlies.
      const u = -WIND * dcos(ay * 4.2);
      let wx = z * u, wy = 0, wz = -x * u; // east is (z, 0, -x) / cos(lat); the cos(lat) falloff cancels it
      // Curl of a radial potential for eddies.
      const f = 1.6;
      const gx = (wn.noise((x + eps) * f, y * f, z * f) - wn.noise((x - eps) * f, y * f, z * f)) / (2 * eps);
      const gy = (wn.noise(x * f, (y + eps) * f, z * f) - wn.noise(x * f, (y - eps) * f, z * f)) / (2 * eps);
      const gz = (wn.noise(x * f, y * f, (z + eps) * f) - wn.noise(x * f, y * f, (z - eps) * f)) / (2 * eps);
      const k = 0.22;
      wx += k * (y * gz - z * gy);
      wy += k * (z * gx - x * gz);
      wz += k * (x * gy - y * gx);
      const s = W_DT / R;
      dirToBilinear(x - wx * s, y - wy * s, z - wz * s, SIM_N);
      this.gi[c * 4] = bil.i00; this.gi[c * 4 + 1] = bil.i10; this.gi[c * 4 + 2] = bil.i01; this.gi[c * 4 + 3] = bil.i11;
      this.gw[c * 4] = bil.w00; this.gw[c * 4 + 1] = bil.w10; this.gw[c * 4 + 2] = bil.w01; this.gw[c * 4 + 3] = bil.w11;
      this.q[c] = world.land[c] ? 0.3 : 0.5;
      this.soil[c] = world.moist[c];
    }
    for (let i = 0; i < 90; i++) this.step(-(90 - i) * W_DT, 0);
  }

  restore(q: Float32Array, soil: Float32Array): void {
    this.q.set(q);
    this.soil.set(soil);
    for (let c = 0; c < q.length; c++) this.cloud[c] = smoothstep(0.36, 0.82, q[c]);
  }

  step(time: number, season: number): void {
    const { grid, land, tempSea, elev } = this.world;
    const n = grid.count;
    const dirs = grid.dirs;
    const q = this.q, q2 = this.q2, gi = this.gi, gw = this.gw, soil = this.soil, cloud = this.cloud;
    const conv = this.conv;
    const dt = W_DT;
    const ox = time * 0.0011, oy = -time * 0.0007, oz = time * 0.0009;
    for (let c = 0; c < n; c++) {
      const g = c * 4;
      let a = q[gi[g]] * gw[g] + q[gi[g + 1]] * gw[g + 1] + q[gi[g + 2]] * gw[g + 2] + q[gi[g + 3]] * gw[g + 3];
      const x = dirs[c * 3], y = dirs[c * 3 + 1], z = dirs[c * 3 + 2];
      const e = elev[c] > 0 ? elev[c] : 0;
      const T = clamp(tempSea[c] + SEASON_TEMP * y * season - LAPSE * e, 0, 1);
      let rain: number;
      if (!land[c]) {
        const cv = conv.noise(x * 2.3 + ox, y * 2.3 + oy, z * 2.3 + oz);
        const s = smoothstep(0.0, 0.55, cv);
        a += dt * 0.016 * (0.25 + 0.75 * T) * s * (1.2 - a);
        rain = a > 0.95 ? (a - 0.95) * 0.05 * dt : 0;
      } else {
        a += dt * 0.002 * soil[c] * (1 - a);
        const crit = 0.6 - 0.05 * (e > 3 ? 3 : e) + 0.1 * T;
        rain = (a > crit ? (a - crit) * 0.022 * dt : 0) + a * 0.0012 * dt;
        let sm = soil[c] + rain * 2.4;
        sm -= sm * dt * 0.0035 * (0.4 + T);
        soil[c] = sm < 0 ? 0 : sm > 1 ? 1 : sm;
      }
      a -= rain;
      a *= 1 - 0.0022 * dt;
      a = a < 0 ? 0 : a > 1.3 ? 1.3 : a;
      q2[c] = a;
      cloud[c] = smoothstep(0.36, 0.82, a);
    }
    this.q = q2;
    this.q2 = q;
  }
}
