import { speciesColor, speciesHue } from '../render/color'
import { YEAR_LEN } from '../sim/constants'
import type { FocusMsg, StatsMsg } from '../sim/protocol'
import { animal, skeleton } from './bones'
import { Cliff } from './cliff'
import { stockFrom, type Collection, type Specimen } from './collection'
import { arrange, fold, hit, WIDE, type Layout } from './layout'
import { drawMind } from './mind'
import { example, explain, findings } from './explain'
import { Room } from './room'
import { change, count, diet, ending, trial, yearOf } from './story'

const el = <T extends HTMLElement>(html: string) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as T }
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const SEEN = 'fossil-record-explained'
/** Private windows can refuse storage; then the page simply explains itself again. */
const seen = { get: () => { try { return !!localStorage.getItem(SEEN) } catch { return false } }, set: () => { try { localStorage.setItem(SEEN, '1') } catch { /* fine */ } } }
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const ICON = {
  back: '<path d="M224 128H40m72-72-72 72 72 72"/>', list: '<path d="M88 64h128M88 128h128M88 192h128M44 64h.1M44 128h.1M44 192h.1"/>', next: '<path d="m96 48 80 80-80 80"/>', prev: '<path d="m160 48-80 80 80 80"/>',
  play: '<path d="M72 40v176l144-88Z"/>', close: '<path d="M200 56 56 200M56 56l144 144"/>', eye: '<path d="M128 56C48 56 16 128 16 128s32 72 112 72 112-72 112-72-32-72-112-72Z"/><circle cx="128" cy="128" r="36"/>',
}
const icon = (n: keyof typeof ICON) => `<svg viewBox="0 0 256 256" aria-hidden="true">${ICON[n]}</svg>`

/** Colours an animal keeps everywhere: its hide in the live world, a paler mineral in the rock. */
function hide(id: number): [number, number, number] {
  const c = [0, 0, 0]; speciesColor(speciesHue(id), id, 0.5, c)
  return c.map((v) => Math.round(255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2))) as [number, number, number]
}
const mineral = (id: number): [number, number, number] => hide(id).map((v, i) => Math.round(v * 0.84 + [214, 178, 140][i] * 0.16)) as [number, number, number]
const css = (c: number[], k = 1) => `rgb(${c.map((v) => Math.min(255, Math.round(v * k))).join(' ')})`

export class Museum {
  private layout: Layout
  private cliff: Cliff
  private over = document.getElementById('over') as HTMLCanvasElement
  private c = this.over.getContext('2d')!
  private live = document.getElementById('live') as HTMLCanvasElement
  private room = new Room(this.live)
  private w = 0; private h = 0
  private zoom = 1; private panX = WIDE / 2; private panY = 0
  private row = 0
  private dirty = true
  private flight = 0
  /** Settles when the camera has reached the chosen fossil. */
  private flown: Promise<unknown> = Promise.resolve()
  private chosen: Specimen | null = null
  private guest = false
  private tally: number[] = []
  private title: HTMLElement; private lever: HTMLInputElement; private year: HTMLElement; private card: HTMLElement; private list: HTMLDialogElement; private hint: HTMLElement; private home: HTMLElement; private tell: HTMLElement
  /** Room the explanation takes from the cliff: on the left, or at the foot of a phone. */
  private left = 0; private foot = 0; private slide = 0
  private living = 0
  private last: HTMLElement | null = null

  constructor(readonly col: Collection, private ui: HTMLElement) {
    this.layout = arrange(col)
    ui.innerHTML = ''
    this.living = findings(col).living
    this.home = el(`<div class="home">
      <header><h1>Fossil record</h1><p>Every shape is one kind of animal: the wider, the more were alive. Tap one to see it walk.</p></header>
      <output id="year"></output><div class="lever"><input type="range" min="0" max="${col.rows}" step="1" value="${col.rows}" aria-label="Time" aria-describedby="year" /><span class="start">Year 1</span></div>
      <nav><button class="chip" data-do="what">What is this?</button><button class="chip" data-do="play">${icon('play')}<span>Replay</span></button><button class="chip" data-do="list">${icon('list')}<span>All ${col.species.length}<i> species</i></span></button><a class="chip about" href="./about.html"><span class="long">How it was made</span><span class="short">About</span></a></nav>
      <p class="hint" hidden></p></div>`)
    this.card = el('<aside class="card" hidden aria-live="off"></aside>')
    this.list = el<HTMLDialogElement>(`<dialog class="list" aria-label="Every species"><header><h2>Every species</h2><button class="round" data-do="shut" aria-label="Close">${icon('close')}</button></header><ul></ul></dialog>`)
    const eg = example(this.layout.places), tint = mineral(eg.s.id)
    this.tell = el(`<aside class="tell" aria-label="What is this?" hidden>${explain(col, eg, this.layout.byId.get(eg.s.parent)!.s, css(tint), css(tint, 0.68))}</aside>`)
    ui.append(this.home, this.tell, this.card, this.list)
    this.title = this.home.querySelector('h1')!; this.lever = this.home.querySelector('input')!; this.year = this.home.querySelector('output')!; this.hint = this.home.querySelector('.hint')!
    this.fillList()
    this.measure()
    if (!this.fromHash() && !seen.get()) this.explain(true, true)
    this.cliff = new Cliff(document.getElementById('cliff') as HTMLCanvasElement, col, this.layout, mineral, this.sx / this.sy)
    this.resize()
    this.listen()
    this.room.onFocus = (f) => this.onFocus(f)
    this.room.onStats = (s) => this.onStats(s)
    this.room.onLost = () => this.say(this.guest ? 'None are left. They did not survive here.' : 'The last one has just died, as it did the first time.')
    requestAnimationFrame(this.tick)
    const id = this.fromHash()
    if (id) { this.setRow(col.rows); void this.open(id, true) } else if (calm.matches) this.setRow(col.rows)
    else this.play()
  }

  // ---------- measuring ----------
  private get small(): boolean { return this.w < 760 }
  /** A phone on its side. */
  private get low(): boolean { return !this.small && this.h < 520 }
  /** Pixels per cliff unit and per row before zooming. */
  private get sx(): number { return Math.max((this.w - this.left - this.margin) / WIDE, 0.62 - 0.17 * Math.min(1, this.left / 350)) }
  /** Room kept clear on the right for the time lever. */
  private get margin(): number { return this.small ? 0 : 84 }
  private get sy(): number { return ((this.h - this.foot) * (this.small ? 0.7 : this.low ? 0.66 : 0.775)) / this.col.rows }
  private get px(): number { return this.sx * this.zoom }
  private get py(): number { return this.sy * this.zoom }
  private X = (x: number) => (x - this.panX) * this.px + this.mid
  /** Screen height of a row at a cliff position, allowing for the fold in the beds. */
  private Y = (row: number, x: number) => this.h - (row + fold(x) - this.panY) * this.py
  private get mid(): number { return this.left + (this.w - this.left - this.margin) / 2 }
  private measure(): void { this.w = innerWidth; this.h = innerHeight }
  /** What the explanation covers at this window size. */
  private covered(): [number, number] { return this.tell.hidden ? [0, 0] : this.small ? [0, this.tell.offsetHeight] : [this.tell.offsetWidth, 0] }

  /** Show or put away the explanation. The cliff moves over so none of it is hidden. */
  private explain(on: boolean, atOnce = false): void {
    if (on === !this.tell.hidden) return
    this.tell.hidden = !on; document.body.classList.toggle('telling', on)
    const [l, f] = this.covered(), l0 = this.left, f0 = this.foot, mine = ++this.slide, from = performance.now()
    if (atOnce) { [this.left, this.foot] = [l, f]; return }
    seen.set()
    if (on) { this.zoom = 1; this.tell.querySelector('.words')!.scrollTop = 0; this.tell.querySelector('h2')!.focus({ preventScroll: true }) } else if (!this.chosen) this.home.querySelector<HTMLElement>('[data-do=what]')!.focus({ preventScroll: true })
    const go = (now: number) => {
      if (mine !== this.slide) return
      const t = calm.matches ? 1 : Math.min(1, Math.max(0, (now - from) / 700)), e = 1 - (1 - t) ** 4
      this.left = l0 + (l - l0) * e; this.foot = f0 + (f - f0) * e
      if (!this.chosen) this.clamp()
      if (t < 1) requestAnimationFrame(go); else { this.cliff.reshape(this.sx / this.sy); this.dirty = true }
    }
    requestAnimationFrame(go)
  }
  private resize(): void {
    this.measure(); this.slide++; [this.left, this.foot] = this.covered()
    const r = Math.min(devicePixelRatio || 1, 2), slow = Math.min(r, 1.5)
    this.cliff.canvas.width = this.w * slow; this.cliff.canvas.height = this.h * slow; this.cliff.ratio = slow
    this.over.width = this.w * r; this.over.height = this.h * r; this.c.setTransform(r, 0, 0, r, 0, 0)
    this.cliff.reshape(this.sx / this.sy)
    this.room.offset = this.small ? { x: 0, y: this.h * 0.2 } : { x: Math.min(220, this.w * 0.15), y: 0 }
    this.room.resize()
    this.clamp()
  }
  private clamp(): void {
    this.zoom = Math.min(7, Math.max(1, this.zoom))
    const half = (this.mid - this.left) / this.px
    this.panX = half * 2 >= WIDE ? WIDE / 2 : Math.min(WIDE - half, Math.max(half, this.panX))
    const base = -34 - this.foot / this.py
    this.panY = Math.min(this.col.rows * 1.32 - this.h / this.py + 34, Math.max(base, this.panY))
    if (this.zoom === 1) this.panY = base
    this.dirty = true
  }

  // ---------- time ----------
  private setRow(row: number): void {
    this.row = Math.min(this.col.rows, Math.max(0, row))
    this.lever.value = String(Math.round(this.row))
    const i = Math.min(this.col.rows - 1, Math.round(this.row)), t = i * this.col.step, year = Math.min(yearOf(t), Math.round(this.years)) // the record stops as year 13 ends
    this.year.innerHTML = `<b>Year ${year}</b><span>generation ${Math.round(this.col.generation[i])}</span>`
    this.lever.setAttribute('aria-valuetext', `Year ${year}, generation ${Math.round(this.col.generation[i])}`)
    this.home.style.setProperty('--at', String(this.row / this.col.rows))
    // The typeface melts with the years. Its axis runs from 1979 to 2050.
    this.title.style.fontVariationSettings = `"YEAR" ${Math.round(1979 + (this.row / this.col.rows) * 46)}`
    this.dirty = true
  }

  private run(ms: number, step: (t: number) => void): Promise<boolean> {
    const mine = ++this.flight, from = performance.now()
    if (calm.matches) ms = Math.min(ms, 1)
    return new Promise((done) => {
      const go = (now: number) => {
        if (mine !== this.flight) return done(false)
        const t = Math.min(1, Math.max(0, (now - from) / ms)); step(t); this.dirty = true
        if (t < 1) requestAnimationFrame(go); else done(true)
      }
      requestAnimationFrame(go)
    })
  }
  play(): void { this.zoom = 1; this.clamp(); void this.run(9000, (t) => this.setRow(this.col.rows * (1 - (1 - t) ** 1.7))) }

  // ---------- drawing ----------
  private tick = (now: number): void => {
    requestAnimationFrame(this.tick)
    const inRoom = this.chosen && this.cliff.hole.r > 2
    if (inRoom) return
    const walking = !calm.matches && !this.chosen
    if (!this.dirty && !walking) return
    if (this.dirty) {
      this.cliff.view = { x: this.panX - this.mid / this.px, row: this.panY, px: this.px, rowPx: this.py }
      this.cliff.top = this.row
      this.cliff.draw()
      this.dirty = false
    }
    this.labels(now)
  }

  /** Everything drawn over the rock: the animals alive at this moment, standing on it, and field tags on the finds. */
  private labels(now: number): void {
    const { c } = this
    c.clearRect(0, 0, this.w, this.h)
    if (this.cliff.hole.r > 0) return
    const row = this.row
    for (const p of this.layout.places) {
      const k = Math.round(row - p.s.from)
      if (k < 0 || (p.s.died >= 0 && k >= p.half.length)) continue
      const n = p.half[Math.min(k, p.half.length - 1)], size = (20 + 38 * p.s.size + Math.min(12, n * 0.35)) * Math.min(1.8, 0.75 + 0.25 * this.zoom) * (this.small ? 0.8 : 1)
      const pace = Math.max(0, n * this.px - size * 0.5), sway = calm.matches ? 0 : Math.sin(now / (2600 - 1400 * p.s.speed) + p.s.id * 2.4)
      const x = this.X(p.x) + sway * pace * 0.55, y = this.Y(row, p.x + (x - this.X(p.x)) / this.px)
      if (x < -60 || x > this.w + 60 || y < 40) continue
      const face = Math.cos(now / (2600 - 1400 * p.s.speed) + p.s.id * 2.4) >= 0 ? 1 : -1, hop = calm.matches ? 0 : Math.abs(Math.sin(now / 170 + p.s.id)) * size * 0.07
      const hue = hide(p.s.id)
      c.save(); c.translate(x, y - size * 0.24 - hop); c.scale(face * size, size); animal(c, p.s, css(hue), css(hue, 0.66), css(hue.map((v) => v + (255 - v) * 0.4))); c.restore()
    }
    const over = this.cliff.hover ? this.layout.byId.get(this.cliff.hover) : null
    const taken: [number, number, number, number][] = []
    const show = [...this.layout.places].sort((a, b) => (b === over ? 1e9 : b.s.peak) - (a === over ? 1e9 : a.s.peak))
    c.textBaseline = 'middle'
    for (const p of show) {
      const mid = Math.min(p.lie, row - 4), loud = p === over
      if (p.s.from > row - 8 && !loud) continue
      const x = this.X(p.x), size = loud ? 15 : 13
      const y = this.Y(Math.max(p.s.from, mid), p.x) + (p.half[p.top - p.s.from] * this.px > 24 ? Math.min(46, p.half[p.top - p.s.from] * this.px * 0.72) + 8 : 0)
      if (x < this.left || x > this.w || y < 90 || y > this.h - this.foot - 20) continue
      c.font = `${loud ? 650 : 520} ${size}px "Atkinson Hyperlegible Next Variable", sans-serif`
      const text = p.s.name, wide = c.measureText(text).width + 16, tall = size + 11
      const box: [number, number, number, number] = [Math.min(this.w - wide - (this.small ? 58 : this.low || this.left ? 78 : 6), Math.max(this.left + 6, x - wide / 2)), y - tall / 2, wide, tall]
      if (!loud && taken.some(([a, b, w, h]) => box[0] < a + w + 5 && box[0] + wide + 5 > a && box[1] < b + h + 4 && box[1] + tall + 4 > b)) continue
      if (!loud && taken.length > (this.small ? 9 : 26) * this.zoom) break
      taken.push(box)
      c.fillStyle = loud ? '#2a1420' : '#eef3f1'; c.beginPath(); c.roundRect(...box, 3); c.fill()
      c.fillStyle = loud ? '#ffffff' : '#2a1420'; c.fillText(text, box[0] + 8, y + 1)
    }
  }

  // ---------- pointers ----------
  private find(x: number, y: number, slack = 9): number {
    const cx = (x - this.mid) / this.px + this.panX, row = (this.h - y) / this.py + this.panY - fold(cx)
    return row > this.row + 26 ? 0 : hit(this.layout, cx, Math.min(row, this.row), slack / this.px)
  }

  private listen(): void {
    const cv = this.cliff.canvas, at = new Map<number, { x: number; y: number }>()
    let moved = 0, pinch = 0
    addEventListener('resize', () => this.resize())
    cv.addEventListener('pointerdown', (e) => { at.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; pinch = 0; try { cv.setPointerCapture(e.pointerId) } catch { /* synthetic event */ } })
    cv.addEventListener('pointermove', (e) => {
      const p = at.get(e.pointerId)
      if (!p) { const id = this.find(e.clientX, e.clientY); if (id !== this.cliff.hover) { this.cliff.hover = id; cv.style.cursor = id ? 'pointer' : this.zoom > 1 ? 'grab' : ''; this.dirty = true } return }
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy)
      if (at.size === 2) { const [a, b] = [...at.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch); pinch = d }
      else if (moved > 6) { this.panX -= dx / this.px; this.panY += dy / this.py; this.clamp() }
    })
    const end = (e: PointerEvent) => {
      if (!at.delete(e.pointerId)) return
      if (e.type === 'pointerup' && moved < 7 && !at.size) { const id = this.find(e.clientX, e.clientY, 14); if (id) location.hash = `#${id}` }
    }
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end)
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.0032))) }, { passive: false })
    this.lever.addEventListener('input', () => { this.flight++; this.setRow(+this.lever.value) })
    addEventListener('hashchange', () => { const id = this.fromHash(); if (id) void this.open(id); else void this.leave() })
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.list.open) { if (this.chosen) location.hash = ''; else this.explain(false) }
      if (this.chosen && !(e.target instanceof HTMLInputElement) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) this.step(e.key === 'ArrowRight' ? 1 : -1)
    })
    this.ui.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do]'); if (!b) return
      const what = b.dataset.do!
      if (what === 'play') this.play()
      else if (what === 'what') this.explain(true)
      else if (what === 'explore') this.explain(false)
      else if (what === 'list') this.list.showModal()
      else if (what === 'shut') this.list.close()
      else if (what === 'home') location.hash = ''
      else if (what === 'next') this.step(1)
      else if (what === 'prev') this.step(-1)
      else if (what === 'other') this.room.find()
      else if (what === 'release') { void this.enter(this.chosen!, !this.guest); this.card.querySelector<HTMLElement>('[data-do=release]')?.focus({ preventScroll: true }) }
      else if (what === 'retry') void this.enter(this.chosen!, this.guest)
      else if (what.startsWith('speed')) { this.room.speed(+what.slice(5)); this.card.querySelectorAll('[data-do^=speed]').forEach((q) => q.setAttribute('aria-pressed', String(q === b))) }
    })
    // Pointing at a name in the explanation lifts that fossil out of the cliff.
    const lift = (e: Event, on: boolean) => { const a = (e.target as HTMLElement).closest<HTMLElement>('[data-lift]'); if (a) { this.cliff.hover = on ? +a.dataset.lift! : 0; this.dirty = true } }
    for (const [name, on] of [['pointerover', true], ['pointerout', false], ['focusin', true], ['focusout', false]] as const) this.tell.addEventListener(name, (e) => lift(e, on))
    this.list.addEventListener('click', (e) => { if (e.target === this.list || (e.target as HTMLElement).closest('a')) this.list.close() })
  }
  private zoomAt(x: number, y: number, k: number): void {
    if (this.chosen) return
    this.flight++
    const cx = (x - this.mid) / this.px + this.panX, r = (this.h - y) / this.py + this.panY
    this.zoom = Math.min(7, Math.max(1, this.zoom * k))
    this.panX = cx - (x - this.mid) / this.px; this.panY = r - (this.h - y) / this.py
    this.clamp()
  }
  private fromHash(): number { const id = +location.hash.slice(1); return this.layout.byId.has(id) ? id : 0 }
  private step(d: number): void { const all = this.col.species, i = all.indexOf(this.chosen!); location.hash = `#${all[(i + d + all.length) % all.length].id}` }

  // ---------- a specimen ----------
  private async open(id: number, now = false): Promise<void> {
    const p = this.layout.byId.get(id)!, before = this.chosen
    if (before?.id === id) return
    if (!before) this.last = document.activeElement as HTMLElement
    this.chosen = p.s; this.guest = false
    this.explain(false)
    this.home.inert = true; document.body.classList.add('in')
    if (!before) this.setRow(this.col.rows)
    this.cliff.hover = 0
    this.fillCard(p.s)
    this.card.hidden = false
    if (before && this.cliff.hole.r > 2) { this.cliff.chosen = id; await this.enter(p.s, false); return }
    // Fly into the rock until the fossil fills the clear part of the screen.
    this.cliff.chosen = id; this.cliff.hole.r = 0
    const z0 = this.zoom, x0 = this.panX, y0 = this.panY
    const wide = p.half[Math.round(p.lie) - p.s.from] ?? 6, z1 = Math.min(7, Math.max(2.4, (this.small ? this.w * 0.3 : this.h * 0.24) / (Math.max(wide, 6) * this.sx)))
    const goal = () => { const kx = this.sx * z1, ky = this.sy * z1; return { x: p.x - (this.room.offset.x + this.w / 2 - this.mid) / kx, y: p.lie + fold(p.x) - (this.h / 2 + this.room.offset.y) / ky } }
    this.flown = this.run(now ? 1 : 1500, (t) => {
      const e = ease(t), g = goal()
      this.zoom = z0 * (z1 / z0) ** e
      const m = z1 === z0 ? e : (1 / z0 - 1 / this.zoom) / (1 / z0 - 1 / z1) // keeps the target still on screen while zooming
      this.panX = x0 + (g.x - x0) * m; this.panY = y0 + (g.y - y0) * m
      this.cliff.strength = e
    })
    await Promise.all([this.flown, this.enter(p.s, false)])
  }

  /** Wake the world this species lived in, or set it down in the last one as a visitor. */
  private async enter(s: Specimen, guest: boolean): Promise<void> {
    this.guest = guest; this.tally = []
    const veil = this.card.querySelector('.state')!, worlds = this.col.worlds, lastWorld = worlds.length - 1
    this.card.classList.toggle('visiting', guest)
    this.fillLive(s)
    this.say(guest ? `Waking year ${yearOf(worlds[lastWorld].time)}, with 60 visitors` : s.world < 0 ? '' : `Waking the world of year ${yearOf(worlds[s.world].time)}`, true)
    if (s.world < 0) { this.say('Too few ever lived at once to visit it. Only the bones are here.'); return }
    try {
      if (guest) await this.room.open(worlds[lastWorld].file, s.id, { file: worlds[stockFrom(this.col, s)].file, species: s.id, count: 60 })
      else await this.room.open(worlds[s.world].file, s.id)
    } catch (e) {
      console.error(e)
      if (this.chosen !== s) return
      veil.innerHTML = '<p role="alert">That world did not wake.</p><button class="chip" data-do="retry">Try again</button>'; return
    }
    if (this.chosen !== s) return
    if (!(this.room.species < 0)) this.say('')
    if (this.cliff.hole.r < 2) {
      this.c.clearRect(0, 0, this.w, this.h)
      const x = this.w / 2 + this.room.offset.x, y = this.h / 2 - this.room.offset.y
      // Let the flight finish before the rock gives way.
      await this.flown
      if (this.chosen !== s) return
      // Cut short by Escape, Back or another species: whoever did that owns the cliff now.
      if (!(await this.run(1700, (t) => { this.cliff.hole = { x, y, r: 0.001 + 2.6 * t ** 1.6 } })) || this.chosen !== s) return
      this.cliff.canvas.style.visibility = this.over.style.visibility = 'hidden'
    }
  }

  private async leave(): Promise<void> {
    if (!this.chosen) return
    this.chosen = null; this.guest = false
    this.cliff.canvas.style.visibility = this.over.style.visibility = ''
    this.card.hidden = true; document.body.classList.remove('in'); this.home.inert = false
    const r = this.cliff.hole.r, z0 = this.zoom, x0 = this.panX, y0 = this.panY
    this.last?.focus()
    if (r > 0) await this.run(700, (t) => { this.cliff.hole.r = r > 0 ? Math.min(r, 1.6) * (1 - t) : 0 })
    if (this.chosen) return
    this.cliff.hole.r = 0; this.room.close()
    await this.run(1100, (t) => { const e = ease(t); this.zoom = z0 * (1 / z0) ** e; const m = z0 === 1 ? e : (1 / z0 - 1 / this.zoom) / (1 / z0 - 1); this.panX = x0 + (WIDE / 2 - x0) * m; this.panY = y0 + (-34 - y0) * m; this.cliff.strength = 1 - e })
    if (!this.chosen) { this.cliff.chosen = 0; this.clamp() }
  }

  private say(text: string, busy = false): void { const s = this.card.querySelector('.state'); if (s) s.innerHTML = text ? `<p role="status"${busy ? ' class="busy"' : ''}>${text}</p>` : '' }

  // ---------- the label ----------
  private fillCard(s: Specimen): void {
    const by = this.layout.byId, p = by.get(s.parent)?.s, kids = this.col.species.filter((q) => q.parent === s.id)
    const kin = (q: Specimen) => `<a href="#${q.id}"><canvas data-beast="${q.id}" width="96" height="64"></canvas>${q.name}</a>`
    const born = yearOf(s.born), end = s.died < 0 ? null : yearOf(s.died)
    const bar = (name: string, v: number, was?: number) => `<li><span>${name}</span><i style="--v:${v.toFixed(3)}${was === undefined ? '' : `;--was:${was.toFixed(3)}`}"${was === undefined ? '' : ' class="was"'}></i></li>`
    this.card.innerHTML = `
      <div class="bar"><button class="round" data-do="home" aria-label="Back to the cliff">${icon('back')}</button><span></span><button class="round" data-do="prev" aria-label="Previous species">${icon('prev')}</button><button class="round" data-do="next" aria-label="Next species">${icon('next')}</button></div>
      <h2 tabindex="-1">${s.name}</h2>
      ${s.why ? `<p class="latin" lang="la">${s.latin}</p><p class="why">${s.why}</p>` : ''}
      <p class="when">${diet(s)}. ${end === null ? `Evolved in year ${born} and never died out` : born === end ? `Evolved and died out in year ${born}` : `Evolved in year ${born}, died out in year ${end}`}. At most ${count(s.peak)} were alive at once.</p>
      <canvas class="bones" width="640" height="300" role="img" aria-label="Its skeleton"></canvas>
      <div class="state"></div>
      <div class="live"></div>
      <h3>Its body</h3><p>${change(s, p)}</p>
      <ul class="traits">${bar('Size', s.size, p?.size)}${bar('Speed', s.speed, p?.speed)}${bar('Senses', s.sense, p?.sense)}${bar('Eats meat', s.diet, p?.diet)}${bar('Likes heat', s.therm, p?.therm)}</ul>
      ${p ? `<p class="key">A longer bar means more of it. The gold notch is its parent, ${p.name}.</p>` : ''}
      <h3>Its end</h3><p>${ending(s, this.col)}</p>
      ${p || kids.length ? `<h3>Family</h3><div class="kin">${p ? kin(p) : ''}${kids.map(kin).join('')}</div>` : ''}`
    const c = this.card.querySelector<HTMLCanvasElement>('.bones')!.getContext('2d')!
    c.fillStyle = c.strokeStyle = '#fbeedb'; c.translate(300, 158); c.scale(450, 450); skeleton(c, s, 0.55)
    this.beasts(this.card)
    this.card.scrollTop = 0
    this.card.querySelector('h2')!.focus({ preventScroll: true })
  }

  /** The part of the label that changes between its own time and the present. */
  private fillLive(s: Specimen): void {
    const box = this.card.querySelector('.live')!, last = yearOf(this.col.worlds.at(-1)!.time)
    if (s.world < 0) { box.innerHTML = ''; return }
    const alive = s.died < 0
    box.innerHTML = `
      <h3>${this.guest ? `Visiting year ${last}` : 'Alive again'}</h3>
      <p>${this.guest ? 'The camera follows one of the visitors.' : `This is its world as it was in year ${yearOf(this.col.worlds[s.world].time)}, running live. The camera follows one of them.`}</p>
      <div class="speeds" role="group" aria-label="Speed"><button data-do="speed1" aria-pressed="true">Real time</button><button data-do="speed8" aria-pressed="false">8 times</button><button data-do="speed40" aria-pressed="false">40 times</button></div>
      <p class="key">Its brain right now: what it senses is on the left, what it decides on the right. Brighter lines are stronger. Gold adds, blue holds back.</p>
      <div class="mind"><canvas width="640" height="330" role="img" aria-label="Its brain at work: what it senses on the left, what it does on the right"></canvas></div>
      <button class="link" data-do="other">${icon('eye')}Follow another one</button>
      <div class="visit">${this.guest
        ? `<p><b class="num">60</b> <span>of them and their young alive in year ${last}</span></p><canvas class="tally" width="640" height="120" role="img" aria-label="How many are alive since the release"></canvas><p>${trial(s, this.living)}</p><p class="key">Ten minutes pass in about 15 seconds at 40 times.</p><button class="chip" data-do="release">Back to its own time</button>`
        : `<h3>Would it survive ${alive ? 'starting again' : 'today'}?</h3><p>Set 60 down in year ${last}, the end of the record, among everything that ${alive ? 'shares its world' : 'came after'}. Then watch their number rise or fall.</p><button class="chip strong" data-do="release">Release 60</button>`}</div>`
  }

  private onFocus(f: FocusMsg): void { const cv = this.card.querySelector<HTMLCanvasElement>('.mind canvas'); if (cv) drawMind(cv, f) }
  private onStats(s: StatsMsg): void {
    if (!this.guest) return
    const kin = new Set([this.room.species]); let n = 0
    for (const q of [...s.species].sort((a, b) => a.id - b.id)) { if (kin.has(q.parent)) kin.add(q.id); if (kin.has(q.id) && q.extinct < 0) n += q.count }
    const num = this.card.querySelector('.num'), cv = this.card.querySelector<HTMLCanvasElement>('.tally')
    if (!num || !cv) return
    num.textContent = count(n); this.tally.push(n); if (this.tally.length > 600) this.tally = this.tally.filter((_, i) => i % 2 === 0)
    const c = cv.getContext('2d')!, top = Math.max(80, ...this.tally)
    c.clearRect(0, 0, 640, 120); c.beginPath(); c.moveTo(0, 120)
    this.tally.forEach((v, i) => c.lineTo((i / Math.max(1, this.tally.length - 1)) * 640, 118 - (v / top) * 108)); c.lineTo(640, 120)
    c.fillStyle = css(hide(this.chosen!.id)); c.fill()
  }

  private fillList(): void {
    this.list.querySelector('ul')!.innerHTML = this.col.species.map((s) => `<li><a href="#${s.id}"><canvas data-beast="${s.id}" width="96" height="64"></canvas><b>${s.name}</b>${s.why ? `<i class="latin" lang="la">${s.latin}</i>` : ''}<span>${s.why ?? `${s.died < 0 ? `year ${yearOf(s.born)} to the end` : `years ${yearOf(s.born)} to ${yearOf(s.died)}`}, ${count(s.peak)} at most`}</span></a></li>`).join('')
    this.beasts(this.list)
  }
  private beasts(root: HTMLElement): void {
    root.querySelectorAll<HTMLCanvasElement>('[data-beast]').forEach((cv) => {
      const s = this.layout.byId.get(+cv.dataset.beast!)!.s, c = cv.getContext('2d')!, hue = hide(s.id), k = 48 + 34 * s.size
      c.translate(46, 40); c.scale(k, k); animal(c, s, css(hue), css(hue, 0.66), css(hue.map((v) => v + (255 - v) * 0.4)))
    })
  }
  get years(): number { return (this.col.rows * this.col.step) / YEAR_LEN }
}
