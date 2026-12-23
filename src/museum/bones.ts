import type { Specimen } from './collection'

type Body = Pick<Specimen, 'speed' | 'diet' | 'sense'>
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** The same body the 3D engine builds: half height at a point along it, tail 0 to snout 1. */
const girth = (t: number) => (t <= 0 || t >= 1 ? 0 : 0.3 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.7) * (0.55 + 0.45 * Math.min(1, t / 0.7)))

/** Side view, one unit long, y down, snout to the right. `bend` curls the spine. */
function frame(b: Body, bend: number) {
  const long = 0.92 + 0.3 * b.speed
  return (t: number, v: number): [number, number] => {
    let z = t - 0.5
    const sn = step(0.12, 0.5, z)
    v *= 1 - 0.3 * b.diet * sn
    z = (z + 0.14 * b.diet * sn) * long
    const a = bend * (z - 0.1)
    return [z * Math.cos(a) + v * Math.sin(a), z * Math.sin(a) * 0.9 - v * Math.cos(a)]
  }
}

const line = (c: CanvasRenderingContext2D, pts: [number, number][], close = false) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); if (close) c.closePath() }
const range = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n)

/** The skeleton, drawn with the context's current colour, in a space one body long. */
export function skeleton(c: CanvasRenderingContext2D, b: Body, bend = 0.9): void {
  const at = frame(b, bend), hunts = b.diet > 0.35
  c.lineCap = 'round'; c.lineJoin = 'round'
  const mid = (t: number) => girth(t) * 0.36
  // Vertebrae, shrinking down the tail, each with a spine on top.
  for (const t of range(0.015, 0.66, 25)) {
    const [x, y] = at(t, mid(t)), r = 0.0065 + 0.055 * girth(t)
    c.beginPath(); c.ellipse(x, y, r * 0.62, r, bend * (t - 0.6), 0, 7); c.fill()
    const [u, v] = at(t - 0.016, mid(t) + r + 0.09 * girth(t) + 0.004)
    c.lineWidth = 0.0055; line(c, [[x, y], [u, v]]); c.stroke()
  }
  // Ribs.
  for (const t of range(0.24, 0.64, 11)) {
    const g = girth(t), top = at(t, mid(t)), side = at(t - 0.035, -g * 0.1), low = at(t - 0.005, -g * 0.72)
    c.lineWidth = 0.0125 - 0.004 * Math.abs(t - 0.44)
    c.beginPath(); c.moveTo(...top); c.quadraticCurveTo(side[0] - 0.03, side[1], ...low); c.stroke()
  }
  // Skull with an eye socket sized by the sense gene, and a jaw.
  const s0 = 0.69, eye = at(0.79, 0.045), r = 0.026 + 0.03 * b.sense
  c.beginPath()
  range(s0, 0.995, 14).forEach((t, i) => { const p = at(t, girth(t) * 0.78 * (0.75 + 0.25 * step(s0, s0 + 0.05, t))); if (i) c.lineTo(...p); else c.moveTo(...p) })
  range(0.985, s0 + 0.03, 10).forEach((t) => c.lineTo(...at(t, -girth(t) * 0.16)))
  c.closePath()
  c.moveTo(eye[0] + r, eye[1]); c.arc(eye[0], eye[1], r, 0, 7, true)
  const nose = at(0.95, 0.022); c.moveTo(nose[0] + 0.008, nose[1]); c.arc(nose[0], nose[1], 0.008, 0, 7, true)
  c.fill('evenodd')
  c.beginPath()
  range(0.7, 0.975, 10).forEach((t, i) => { const p = at(t, -girth(t) * (0.34 + 0.1 * step(0.7, 0.74, t))); if (i) c.lineTo(...p); else c.moveTo(...p) })
  range(0.975, 0.7, 10).forEach((t) => c.lineTo(...at(t, -girth(t) * 0.7 - 0.004)))
  c.closePath(); c.fill()
  // Teeth: pegs for grazers, blades for hunters.
  for (const t of range(0.82, 0.965, hunts ? 6 : 8)) {
    const a = at(t, -girth(t) * 0.14), z = at(t - (hunts ? 0.008 : 0), -girth(t) * 0.16 - (hunts ? 0.05 : 0.021))
    c.lineWidth = hunts ? 0.013 : 0.0085; line(c, [a, z]); c.stroke()
  }
  // Ear spines: tall in meat eaters.
  const lift = 0.21 * (0.45 + 1.2 * b.diet)
  line(c, [at(0.665, mid(0.66)), at(0.65, 0.15), at(0.6, 0.17 + lift), at(0.575, 0.15), at(0.6, mid(0.6))], true); c.fill()
}

/** The living animal from the side. */
export function animal(c: CanvasRenderingContext2D, b: Body, skin: string, dark: string, pale: string): void {
  const at = frame(b, 0), lift = 0.21 * (0.45 + 1.2 * b.diet)
  c.fillStyle = dark; line(c, [at(0.69, 0.16), at(0.61, 0.17 + lift), at(0.55, 0.16)], true); c.fill()
  const top = range(0, 1, 26).map((t) => at(t, girth(t) * 0.85)), low = range(1, 0, 26).map((t) => at(t, -girth(t) * 0.85))
  c.fillStyle = skin; line(c, [...top, ...low], true); c.fill()
  c.fillStyle = pale; line(c, [...range(0.12, 0.97, 18).map((t) => at(t, -girth(t) * 0.42)), ...range(0.97, 0.12, 18).map((t) => at(t, -girth(t) * 0.85))], true); c.fill()
  const e = at(0.77, 0.115); c.fillStyle = '#1d1216'; c.beginPath(); c.arc(e[0], e[1], 0.042, 0, 7); c.fill()
  c.fillStyle = '#fff6ea'; c.beginPath(); c.arc(e[0] + 0.013, e[1] - 0.014, 0.012, 0, 7); c.fill()
}
