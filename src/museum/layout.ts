import type { Collection, Specimen } from './collection'

/** Width of the whole cliff in cliff units. Heights are in rows of the record. */
export const WIDE = 1600
export interface Place { s: Specimen; x: number; /** Half width in cliff units for each row since `from`. */ half: Float32Array; /** Row where it was most numerous. */ top: number; /** Row its skeleton lies at: as near the top count as fits inside the fossil. */ lie: number }
export interface Layout { places: Place[]; byId: Map<number, Place>; scale: number }

/** The layers are gently folded. Rows to add at a horizontal position; the shader has the same three waves. */
export const fold = (x: number) => 15 * Math.sin(x * 0.0041 + 0.6) + 7 * Math.sin(x * 0.0113 + 2.1) + 2.2 * Math.sin(x * 0.031 + 4.0)

const GAP = 9
export const REACH = 20 // rows a new branch takes to swing out from its parent

/**
 * Give every species a column. Each settles as near its parent as it can without touching anything alive at the same time,
 * and the width scale is the largest that lets them all fit.
 */
export function arrange(col: Collection): Layout {
  const list = [...col.species].sort((a, b) => a.born - b.born || a.id - b.id)
  const attempt = (scale: number): Place[] | null => {
    const placed: Place[] = [], byId = new Map<number, Place>()
    const left = new Map<number, [number, number][]>() // row -> taken intervals
    const free = (x: number, from: number, half: Float32Array) => {
      for (let k = -REACH - 6; k < half.length + 10; k += 2) {
        const row = from + k, h = (half[Math.min(half.length - 1, Math.max(0, k))] ?? 1) + GAP
        for (const [a, b] of left.get(row >> 1) ?? []) if (x + h > a && x - h < b) return false
      }
      return true
    }
    for (const s of list) {
      const half = Float32Array.from(smooth(s.counts), (n) => (n > 0 ? 1.4 + scale * Math.sqrt(n) : 1))
      const p = byId.get(s.parent), widest = Math.max(...half)
      const start = p ? p.x : placed.length ? WIDE * 0.86 : WIDE * 0.45
      let x = NaN
      for (let d = 0; d < WIDE; d += 3) {
        for (const c of s.id & 1 ? [start + d, start - d] : [start - d, start + d]) {
          if (c - widest < 34 || c + widest > WIDE - 34) continue
          if (free(c, s.from, half)) { x = c; break }
        }
        if (!Number.isNaN(x)) break
      }
      if (Number.isNaN(x)) return null
      let top = 0
      s.counts.forEach((n, k) => { if (n > s.counts[top]) top = k })
      // A skeleton is about half as tall as it is long, and rows are about as tall as units are wide.
      const body = Math.max(half[top] * 1.95, 30) * 0.27, end = s.from + half.length
      const lie = half.length > body * 2 ? Math.min(end - body, Math.max(s.from + body, s.from + top)) : s.from + half.length / 2
      const place = { s, x, half, top: s.from + top, lie }
      placed.push(place); byId.set(s.id, place)
      half.forEach((h, k) => { const r = (s.from + k) >> 1; (left.get(r) ?? left.set(r, []).get(r)!).push([x - h, x + h]) })
    }
    return placed
  }
  let lo = 0.02, hi = 8, best = attempt(lo)
  for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2, r = attempt(mid); if (r) { best = r; lo = mid } else hi = mid }
  if (!best) throw new Error('The collection does not fit the cliff')
  return { places: best, byId: new Map(best.map((p) => [p.s.id, p])), scale: lo }
}

function smooth(v: number[]): number[] {
  return v.map((_, i) => { let s = 0, w = 0; for (let k = -3; k <= 3; k++) { const q = v[i + k]; if (q === undefined) continue; const a = 4 - Math.abs(k); s += q * a; w += a } return v[i] ? s / w : 0 })
}

/** Which species is at a point, or 0. */
export function hit(l: Layout, x: number, row: number, slack: number): number {
  let best = 0, near = Infinity
  for (const p of l.places) {
    const k = Math.round(row - p.s.from)
    if (k < -slack || k > p.half.length + slack) continue
    const d = Math.abs(x - p.x) - (p.half[Math.min(p.half.length - 1, Math.max(0, k))] ?? 0)
    if (d < slack && d < near) { near = d; best = p.s.id }
  }
  return best
}
