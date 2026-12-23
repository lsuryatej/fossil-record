import { P } from './params';
import { clamp, dsin, smoothstep } from './math';

export interface Climate {
  /** Added to every temperature: below zero in cold ages, above in warm ones. */
  warm: number;
  /** 0 clear sky, 1 sunless after an impact. Plants stop growing. */
  dust: number;
}

export interface Impact { time: number; size: number }

const MIN = 60;

/** Impacts come every hour or two of sim time, never in the first forty minutes. Fixed by the seed. */
export function impacts(seed: number, until: number): Impact[] {
  const out: Impact[] = [];
  let s = (seed ^ 0x9e3779b9) >>> 0;
  const next = () => { s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0; return ((s ^ (s >>> 13)) >>> 0) / 4294967296; };
  let t = (45 + 50 * next()) * MIN;
  while (t < until) {
    out.push({ time: t, size: 0.55 + 0.45 * next() });
    t += (75 + 70 * next()) * MIN;
  }
  return out;
}

/** Two slow cycles, out of step, so warm and cold ages never repeat exactly. */
export function warmAt(seed: number, time: number): number {
  const a = (seed & 1023) / 1023, b = ((seed >>> 10) & 1023) / 1023;
  const ease = smoothstep(8 * MIN, 30 * MIN, time);
  return ease * (0.11 * dsin((6.2831853 * time) / (74 * MIN) + a * 6.2831853) + 0.07 * dsin((6.2831853 * time) / (31 * MIN) + b * 6.2831853));
}

/** Dust falls out over a few minutes. */
export function dustAt(list: Impact[], time: number): number {
  let d = 0;
  for (const i of list) {
    const age = time - i.time;
    if (age >= 0 && age < 7 * MIN) d = Math.max(d, i.size * clamp(1.15 - age / (P.DUST_MIN * MIN), 0, 1));
  }
  return d;
}
