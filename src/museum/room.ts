import type { Engine } from '../render/engine'
import { sunDirAt } from '../sim/time'
import type { FocusMsg, FromWorker, StatsMsg, ToWorker } from '../sim/protocol'

const cache = new Map<string, Promise<ArrayBuffer>>()
/** Fetch a saved world and unzip it. Kept, since neighbours in the cliff often share one. */
export function fetchWorld(file: string): Promise<ArrayBuffer> {
  if (!cache.has(file)) {
    const job = (async () => {
      const r = await fetch(`./collection/${file}`)
      if (!r.ok || !r.body) throw new Error(`The saved world ${file} did not load`)
      const bytes = new Uint8Array(await r.arrayBuffer())
      // Some servers unzip on the way out.
      if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.buffer
      return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    })()
    job.catch(() => cache.delete(file))
    cache.set(file, job)
  }
  return cache.get(file)!
}

/** The living half of the museum: one saved world, resumed, with the camera on one animal. */
export class Room {
  private engine: Engine | null = null
  private worker: Worker | null = null
  private turn = 0
  private running = false
  private last = 0
  private wanted = 0
  private now = 0
  private ready: (() => void) | null = null
  species = 0
  onFocus: (f: FocusMsg) => void = () => {}
  onStats: (s: StatsMsg) => void = () => {}
  onLost: () => void = () => {}
  offset = { x: 0, y: 0 }

  constructor(private canvas: HTMLCanvasElement) {}

  private send(m: ToWorker, move: Transferable[] = []): void { this.worker!.postMessage(m, move) }

  /** Resolves once the world is on screen with an animal in view. */
  async open(file: string, species: number, guests?: { file: string; species: number; count: number }): Promise<void> {
    const turn = ++this.turn
    const [world, other, { Engine }] = await Promise.all([fetchWorld(file), guests ? fetchWorld(guests.file) : null, import('../render/engine')])
    if (turn !== this.turn) return
    if (!this.engine) { this.engine = new Engine(this.canvas); this.controls() }
    this.worker?.terminate()
    this.worker = new Worker(new URL('../sim/worker.ts', import.meta.url), { type: 'module' })
    this.engine.release(); this.wanted = 0; this.species = species
    const e = this.engine, w = this.worker
    e.offset = this.offset; e.resize()
    const shown = new Promise<void>((done, fail) => {
      this.ready = done
      w.onerror = (x) => fail(new Error(x.message || 'The world could not be woken'))
      w.onmessage = (m: MessageEvent<FromWorker>) => {
        const msg = m.data
        if (msg.type === 'world') { if (msg.guests) this.species = msg.guests; e.setWorld(msg) }
        else if (msg.type === 'fields') e.setFields(msg)
        else if (msg.type === 'state') e.setClock(msg)
        else if (msg.type === 'agents') { e.setAgents(msg); this.now = msg.time; if (!this.wanted) this.find() }
        else if (msg.type === 'stats') this.onStats(msg)
        else if (msg.type === 'focus') { if (msg.alive) { e.focus = msg; this.onFocus(msg) } else if (msg.id === this.wanted) setTimeout(() => { if (w === this.worker && msg.id === this.wanted) this.find() }, 1200) }
      }
    })
    const a = world.slice(0), b = other?.slice(0)
    this.send({ type: 'load', world: a, heightRes: e.tier.heightRes, visit: species, guests: b && guests ? { world: b, species: guests.species, count: guests.count } : undefined }, b ? [a, b] : [a])
    this.speed(1)
    if (!this.running) { this.running = true; this.last = 0; requestAnimationFrame(this.frame) }
    await shown
  }

  /** Follow another member, preferring one that is well fed, grown and in daylight. */
  find(): void {
    const e = this.engine!, c = e.creatures, sun = [0, 0, 0]
    sunDirAt(this.now, sun)
    let best = 0, score = -9
    for (let i = 0; i < c.n; i++) {
      if (!c.ids[i] || c.species[i] !== this.species || c.ids[i] === this.wanted) continue
      const d = c.p1[i * 3] * sun[0] + c.p1[i * 3 + 1] * sun[1] + c.p1[i * 3 + 2] * sun[2]
      const v = -1.2 * Math.max(0, 0.5 - d) + 0.7 * Math.min(0.7, c.a[i * 4 + 2]) + 0.2 * Math.min(1, c.a[i * 4 + 3] / 60) - 0.2 * Math.max(0, c.a[i * 4 + 3] / 300 - 1)
      if (v > score) { score = v; best = c.ids[i] }
    }
    if (!best) { if (c.count) { this.wanted = -1; this.onLost(); this.ready?.(); this.ready = null } return }
    this.wanted = best
    const slot = c.slotOf(best), o = slot * 3
    if (this.ready) { e.setClock({ type: 'state', tick: 0, time: this.now, speed: 1, tickMs: 0 }); e.rig.lookAt(c.p1[o], c.p1[o + 1], c.p1[o + 2], 9); e.rig.alt = 16; this.ready(); this.ready = null }
    e.follow(best); e.rig.altT = 6.2
    this.send({ type: 'focus', id: best })
  }

  speed(v: number): void { if (this.worker) this.send({ type: 'speed', speed: v }) }

  private frame = (now: number): void => {
    if (!this.running) return
    requestAnimationFrame(this.frame)
    if (now - this.last < 14) return
    this.last = now
    this.engine!.frame(now)
  }

  close(): void { this.turn++; this.running = false; this.ready = null; this.worker?.terminate(); this.worker = null }
  resize(): void { if (this.engine) { this.engine.offset = this.offset; this.engine.shift() } }

  private controls(): void {
    const { canvas } = this, e = this.engine!, at = new Map<number, { x: number; y: number }>()
    let pinch = 0, moved = 0
    canvas.addEventListener('pointerdown', (v) => { at.set(v.pointerId, { x: v.clientX, y: v.clientY }); pinch = 0; moved = 0; e.dragging = true; try { canvas.setPointerCapture(v.pointerId) } catch { /* synthetic event */ } })
    canvas.addEventListener('pointermove', (v) => {
      const p = at.get(v.pointerId); if (!p) return
      const dx = v.clientX - p.x, dy = v.clientY - p.y; p.x = v.clientX; p.y = v.clientY; moved += Math.abs(dx) + Math.abs(dy)
      if (at.size === 2) { const [a, b] = [...at.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) e.rig.zoom((pinch - d) * 4); pinch = d } else e.rig.twist(dx, dy)
    })
    const end = (v: PointerEvent) => {
      at.delete(v.pointerId); pinch = 0; e.dragging = at.size > 0
      if (v.type === 'pointerup' && moved < 5) { const id = e.pick(v.clientX, v.clientY); if (id) { this.wanted = id; e.follow(id); this.send({ type: 'focus', id }) } }
    }
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end)
    canvas.addEventListener('wheel', (v) => { v.preventDefault(); const d = v.deltaY * (v.ctrlKey ? 6 : Math.abs(v.deltaY) < 40 ? 2.5 : 1); e.rig.zoom(Math.max(-300, Math.min(300, d))) }, { passive: false })
  }
}
