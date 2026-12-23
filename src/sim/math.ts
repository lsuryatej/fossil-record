// Deterministic math: only +, -, *, /, sqrt, floor, round. No engine-dependent trig.
export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
const HALF_PI = 1.5707963267948966;

export function dsin(x: number): number {
  x = x - TAU * Math.round(x / TAU);
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  const x2 = x * x;
  return (
    x *
    (1 +
      x2 *
        (-1 / 6 +
          x2 * (1 / 120 + x2 * (-1 / 5040 + x2 * (1 / 362880 + x2 * (-1 / 39916800))))))
  );
}

export function dcos(x: number): number {
  return dsin(x + HALF_PI);
}

export function dtanh(x: number): number {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

export function clamp(x: number, a: number, b: number): number {
  return x < a ? a : x > b ? b : x;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** x^p for x >= 0 using exp/log free path is not possible, so use sqrt chains for the few exponents we need. */
export function pow075(x: number): number {
  const s = Math.sqrt(x);
  return s * Math.sqrt(s);
}
export function pow15(x: number): number {
  return x * Math.sqrt(x);
}
export function pow125(x: number): number {
  return x * Math.sqrt(Math.sqrt(x));
}
