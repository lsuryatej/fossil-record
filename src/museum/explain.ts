import type { Collection, Specimen } from './collection'
import type { Place } from './layout'
import { median } from './odds'
import { count, mean, yearOf } from './story'

export interface Findings {
  kinds: number; gone: number
  /** Animals whose cause of death was written down, and the share of each cause: starved, eaten, heat or cold, old age. */
  deaths: number; shares: [number, number, number, number]
  /** Sixty released into the last age: how many a typical extinct and a typical living kind had left. */
  extinct: number; living: number
  /** The extinct kind that did best there. */
  best: Specimen; bestLeft: number
}

/** What the whole record adds up to. Every figure on the page comes from here, so none can drift from the data. */
export function findings(col: Collection): Findings {
  const tried = (dead: boolean) => col.species.filter((s) => s.trial && s.died >= 0 === dead), typical = (l: Specimen[]) => Math.round(median(l.map((s) => mean(s.trial!))))
  const ends = [0, 1, 2, 3].map((i) => col.species.reduce((a, s) => a + s.ends[i], 0)), deaths = ends.reduce((a, b) => a + b, 0)
  const best = [...tried(true)].sort((a, b) => mean(b.trial!) - mean(a.trial!))[0]
  return { kinds: col.species.length, gone: col.species.filter((s) => s.died >= 0).length, deaths, shares: ends.map((n) => n / deaths) as Findings['shares'], extinct: typical(tried(true)), living: typical(tried(false)), best, bestLeft: Math.round(mean(best.trial!)) }
}

/** The fossil that shows the idea most plainly: extinct, with a parent, and widest somewhere in the middle of its life. */
export function example(places: Place[]): Place {
  const clear = (p: Place) => { const t = (p.top - p.s.from) / p.half.length; return p.s.died >= 0 && p.s.parent > 0 && t > 0.3 && t < 0.72 }
  return [...places].filter(clear).sort((a, b) => b.s.peak - a.s.peak)[0] ?? places.find((p) => p.s.died >= 0)!
}

const W = 352, H = 214, TOP = 14, FOOT = 26, MID = 104
/** One real fossil from the cliff, with its three telling points named. */
export function figure(p: Place, parent: Specimen, rgb: string, dark: string): string {
  const n = p.half.length, wide = Math.max(...p.half), y = (k: number) => H - FOOT - (k / (n - 1)) * (H - FOOT - TOP), half = (k: number) => (k > n - 4 ? 1 : 1 + (p.half[k] / wide) * 45)
  const ks = Array.from({ length: 90 }, (_, i) => Math.round((i / 89) * (n - 1))), side = (d: number, s = 1) => ks.map((k) => `${(MID + d * half(k) * s).toFixed(1)} ${y(k).toFixed(1)}`)
  const shape = (s: number) => `M${side(-1, s).join('L')}L${side(1, s).reverse().join('L')}Z`
  const at = p.top - p.s.from, note = (k: number, dx: number, head: string, rest: string) => `<path class="lead" d="M${MID + dx + 5} ${y(k)}H186"/><text x="192" y="${y(k) + (k === 0 ? -8 : 1)}"><tspan class="strong">${head}</tspan><tspan x="192" dy="18">${rest}</tspan></text>`
  return `<svg class="figure" viewBox="0 0 ${W} ${H}" role="img" aria-label="${p.s.name} as drawn on the cliff. At the bottom it splits from ${parent.name} in year ${yearOf(p.s.born)}. It is widest where ${count(p.s.peak)} were alive. It ends where the last one died, in year ${yearOf(p.s.died)}.">
    <path class="axis" d="M22 ${H - FOOT}V${TOP + 4}m-6 8 6-8 6 8"/><text class="time" transform="translate(12 ${H / 2 - 4}) rotate(-90)">Time</text>
    <path class="stem" d="M${MID} ${y(0)}q0 14 -22 16H34" style="stroke:${rgb}"/>
    <path d="${shape(1)}" style="fill:${rgb}"/><path d="${shape(0.55)}" style="fill:${dark}"/><path d="${shape(0.2)}" style="fill:${rgb}"/>
    ${note(n - 1, 1, 'The last one dies', `Year ${yearOf(p.s.died)}`)}${note(at, half(at), `Widest: ${count(p.s.peak)} alive`, 'More animals, wider')}${note(0, half(0), 'A new kind splits off', `Year ${yearOf(p.s.born)}`)}</svg>`
}

const pc = (v: number) => `${Math.round(v * 100)}%`
/** What this page is, how to read the cliff, and what its numbers say. */
export function explain(col: Collection, p: Place, parent: Specimen, rgb: string, dark: string): string {
  const f = findings(col), years = Math.round((col.rows * col.step) / 1440), top = Math.max(f.living, f.extinct) * 1.25
  const bar = (name: string, v: number) => `<li><span>${name}</span><i class="was" style="--v:${(v / top).toFixed(3)};--was:${(60 / top).toFixed(3)}"></i><b>${v}</b></li>`
  const cause = (name: string, i: number) => `<li><i class="c${i}"></i>${name} <b>${pc(f.shares[i])}</b></li>`
  return `<div class="words">
    <p class="name" aria-hidden="true">Fossil record</p>
    <h2 tabindex="-1">Evolution, kept in rock</h2>
    <p>A computer ran a small planet for ${years} of its years. Nobody designed the animals. Each was born with a mix of its parents’ genes, slightly changed, and those that lived long enough to breed passed theirs on.</p>
    <p>This cliff is the record of every kind that took hold. Tap any fossil and its world wakes up, with the animal alive in it.</p>
    <h3>How to read it</h3>
    <p>Each coloured shape is one kind of animal. The bottom is the start and the top is today.</p>
    ${figure(p, parent, rgb, dark)}
    <p class="key">A real one: <a href="#${p.s.id}" data-lift="${p.s.id}">${p.s.name}</a>. Shapes that reach the top never died out.</p>
    <h3>What the numbers say</h3>
    <p><b>Dying out is normal.</b> ${f.kinds} kinds evolved and ${f.gone} died out. (Kinds that stayed under 40 animals are not shown.)</p>
    <p><b>Heat and cold killed far more than hunters did.</b> These are the causes of ${count(f.deaths)} deaths.</p>
    <div class="causes" aria-hidden="true">${[2, 0, 3, 1].map((i) => `<i class="c${i}" style="flex:${f.shares[i].toFixed(4)}"></i>`).join('')}</div>
    <ul class="causelist">${cause('Heat or cold', 2)}${cause('Hunger', 0)}${cause('Old age', 3)}${cause('Hunters', 1)}</ul>
    <p><b>Extinct kinds usually do worse today.</b> Sixty of each kind were released into the final year. Ten minutes of its time later, this many were alive:</p>
    <ul class="traits tries">${bar('Extinct', f.extinct)}${bar('Living', f.living)}</ul>
    <p class="key">Middle value for each group. The gold notch is the 60 they began with.</p>
    <p><b>One came back stronger.</b> <a href="#${f.best.id}" data-lift="${f.best.id}">${f.best.name}</a> grew from 60 to ${count(f.bestLeft)}. ${col.invader?.id === f.best.id ? 'In its own time it had been stuck on one landmass.' : ''}</p>
  </div>
  <div class="foot"><button class="chip strong" data-do="explore">Explore the cliff</button><a href="./about.html">How it was made</a></div>`
}
