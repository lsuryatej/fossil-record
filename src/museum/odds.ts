import { Rng } from '../sim/rng'

export const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
/** How often shuffled labels split the values at least as unevenly as the real ones, judged by ranks and by medians. */
export function odds(a: number[], b: number[], shuffles = 100_000): { ranks: number; medians: number } {
  const v = [...a, ...b], order = [...v].sort((x, y) => x - y), rank = v.map((x) => (order.indexOf(x) + order.lastIndexOf(x)) / 2), at = v.map((_, i) => i), rng = new Rng(7), k = a.length
  const middle = (rank.reduce((p, q) => p + q, 0) * k) / v.length
  const lean = () => { let n = 0; for (let i = 0; i < k; i++) n += rank[at[i]]; return Math.abs(n - middle) }
  const gap = () => Math.abs(median(at.slice(0, k).map((i) => v[i])) - median(at.slice(k).map((i) => v[i])))
  const l0 = lean() - 1e-9, g0 = gap() - 1e-9; let ranks = 0, medians = 0
  for (let t = 0; t < shuffles; t++) {
    for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [at[i], at[j]] = [at[j], at[i]] }
    if (lean() >= l0) ranks++
    if (gap() >= g0) medians++
  }
  return { ranks: ranks / shuffles, medians: medians / shuffles }
}
