// OKLCH -> linear sRGB, for a palette that stays muted and evenly spaced.
export function oklch(L: number, C: number, hDeg: number, out: Float32Array | number[], o = 0): void {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  out[o] = Math.max(0, 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  out[o + 1] = Math.max(0, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  out[o + 2] = Math.max(0, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
}

/** Display colour for a species palette position, with the creature's hue gene as a small shift. */
export function speciesColor(speciesHue: number, id: number, hueGene: number, out: Float32Array | number[], o = 0): void {
  // Hues run from teal through blue, violet, pink and red to orange, skipping the greens and
  // yellows the terrain already uses.
  const L = 0.62 + 0.14 * ((id * 0.381966) % 1);
  oklch(L, 0.125, 160 + speciesHue * 260 + (hueGene - 0.5) * 30, out, o);
}

/** Raw gene colour, for the "gene colour" display mode. */
export function geneColor(hueGene: number, out: Float32Array | number[], o = 0): void {
  oklch(0.68, 0.11, hueGene * 360, out, o);
}

export function glowColor(glowGene: number, out: Float32Array | number[], o = 0): void {
  oklch(0.86, 0.13, 150 + glowGene * 200, out, o);
}

/** Palette position for a species id. Consecutive ids land far apart. */
export function speciesHue(id: number): number {
  return (0.2 + id * 0.61803398875) % 1;
}

export function toCss(lin: ArrayLike<number>, o = 0, alpha = 1): string {
  const f = (v: number) => Math.round(255 * Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2));
  return `rgba(${f(lin[o])}, ${f(lin[o + 1])}, ${f(lin[o + 2])}, ${alpha})`;
}
