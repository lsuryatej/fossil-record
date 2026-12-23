import { B1, B2, NH, NI, W1, W2 } from '../sim/genome'
import type { FocusMsg } from '../sim/protocol'

const SENSES: [string, number[]][] = [['Food', [0, 1, 2]], ['Prey', [3, 4, 5]], ['Danger', [6, 7, 8]], ['Mate', [9, 10, 11]], ['Hunger', [12]], ['Ground', [13]], ['Heat', [14]]]
const WARM = '#f2b33d', COOL = '#7fc4c6', BASE = 'rgba(251, 238, 219, .22)'

/** The animal's real network, with the signals running through it right now. Gold pushes, blue holds back. */
export function drawMind(cv: HTMLCanvasElement, f: FocusMsg): void {
  const c = cv.getContext('2d')!, W = cv.width, H = cv.height, w = f.brain
  c.clearRect(0, 0, W, H)
  const x0 = 118, x1 = 350, x2 = 520, y = (i: number, n: number) => 16 + ((H - 32) * (i + 0.5)) / n
  const hid = Array.from({ length: NH }, (_, h) => { let a = w[B1 + h]; for (let i = 0; i < NI; i++) a += w[W1 + h * NI + i] * f.inputs[i]; return Math.tanh(a) })
  const wire = (xa: number, ya: number, xb: number, yb: number, v: number) => {
    const k = Math.min(1, Math.abs(v)); if (k < 0.03) return
    c.globalAlpha = 0.12 + 0.88 * k; c.strokeStyle = v > 0 ? WARM : COOL; c.lineWidth = 0.6 + 4.2 * k
    c.beginPath(); c.moveTo(xa, ya); c.bezierCurveTo((xa + xb) / 2, ya, (xa + xb) / 2, yb, xb, yb); c.stroke()
  }
  SENSES.forEach(([, from], s) => { for (let h = 0; h < NH; h++) wire(x0, y(s, 7), x1, y(h, NH), from.reduce((a, i) => a + w[W1 + h * NI + i] * f.inputs[i], 0) * 0.5) })
  for (let o = 0; o < 2; o++) for (let h = 0; h < NH; h++) wire(x1, y(h, NH), x2, y(o * 2 + 0.5, 4), w[W2 + o * NH + h] * hid[h] * 0.5)
  c.globalAlpha = 1
  const dot = (x: number, yy: number, v: number, r: number) => { c.fillStyle = '#2a1420'; c.beginPath(); c.arc(x, yy, r + 3, 0, 7); c.fill(); c.fillStyle = Math.abs(v) < 0.05 ? BASE : v > 0 ? WARM : COOL; c.beginPath(); c.arc(x, yy, r * (0.45 + 0.55 * Math.min(1, Math.abs(v))), 0, 7); c.fill() }
  c.font = '500 25px "Atkinson Hyperlegible Next Variable", sans-serif'; c.textBaseline = 'middle'
  SENSES.forEach(([name, from], s) => { const v = from.reduce((a, i) => (Math.abs(f.inputs[i]) > Math.abs(a) ? f.inputs[i] : a), 0); dot(x0, y(s, 7), v, 9); c.fillStyle = '#fbeedb'; c.textAlign = 'right'; c.fillText(name, x0 - 20, y(s, 7) + 1) })
  hid.forEach((v, h) => dot(x1, y(h, NH), v, 8))
  const out = [0, 1].map((o) => { let a = w[B2 + o]; for (let h = 0; h < NH; h++) a += w[W2 + o * NH + h] * hid[h]; return Math.tanh(a) })
  c.textAlign = 'left'
  ;[[out[0] > 0.12 ? 'Right' : out[0] < -0.12 ? 'Left' : 'Straight', out[0]], [out[1] > 0.3 ? 'Run' : out[1] > -0.4 ? 'Walk' : 'Stand', (out[1] + 1) / 2]].forEach(([name, v], o) => { dot(x2, y(o * 2 + 0.5, 4), v as number, 13); c.fillStyle = '#fbeedb'; c.fillText(name as string, x2 + 26, y(o * 2 + 0.5, 4) + 1) })
}
