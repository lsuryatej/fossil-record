import { AXIAL_TILT, DAY_LEN, YEAR_LEN } from './constants';
import { TAU, dcos, dsin } from './math';

/** sin of the year angle, -1 (southern summer) .. 1 (northern summer). */
export function seasonAt(time: number): number {
  return dsin((TAU * time) / YEAR_LEN);
}

/** Unit vector pointing from the planet towards the sun. */
export function sunDirAt(time: number, out: Float32Array | number[]): void {
  const day = (TAU * time) / DAY_LEN;
  const decl = AXIAL_TILT * seasonAt(time);
  const cd = dcos(decl);
  out[0] = dcos(day) * cd;
  out[1] = dsin(decl);
  out[2] = dsin(day) * cd;
}
