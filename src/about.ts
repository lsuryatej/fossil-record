import '@fontsource-variable/climate-crisis/year.css'
import '@fontsource-variable/atkinson-hyperlegible-next'
import './styles.css'
import './about.css'
import type { Collection, Specimen } from './museum/collection'
import { mean, yearOf } from './museum/story'
import { Rng } from './sim/rng'
import { YEAR_LEN } from './sim/constants'

const col: Collection = await (await fetch('./collection/collection.json')).json()
const put = (id: string, text: string) => (document.getElementById(id)!.textContent = text)
const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen']
const say = (n: number) => words[n] ?? String(n)
const by = new Map(col.species.map((s) => [s.id, s]))

put('years', say(yearOf(col.rows * col.step)))
put('worlds', say(col.worlds.length))

// How many times did meat eating arise? Count hunters whose parent was not one.
const hunts = (s?: Specimen) => !!s && s.diet > 0.35
const later = col.species.filter((s) => hunts(s) && s.parent && !hunts(by.get(s.parent)))
// Longest stretch with no animal able to hunt.
let gap = [0, 0], open = -1
col.hunters.forEach((n, i) => { if (n === 0) { if (open < 0) open = i; if (i - open > gap[1] - gap[0]) gap = [open, i] } else open = -1 })
const when = (row: number) => yearOf(row * col.step), list = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
put('hunters', `The world began with one kind of grazer and one kind of hunter.${gap[1] - gap[0] > 30 && gap[1] < col.rows - 1
  ? ` The hunters dwindled, and from year ${when(gap[0])} to year ${when(gap[1])} not one animal alive could hunt. Then a grazing line took to carrion, and hunting began again.` : ''}${later.length
  ? ` ${list(later.map((s) => `${s.name} (year ${yearOf(s.born)})`))} came from ${list([...new Set(later.map((s) => by.get(s.parent)!.name))])}, which mostly grazed.` : ''}`)

const tried = col.species.filter((s) => s.trial), lost = tried.reduce((a, s) => a + s.trial!.filter((n) => !n).length, 0), tries = tried.reduce((a, s) => a + s.trial!.length, 0)
const middle = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const gone = tried.filter((s) => s.died >= 0), here = tried.filter((s) => s.died < 0), top = [...tried].sort((a, b) => mean(b.trial!) - mean(a.trial!))
const best = top[0], inv = col.invader && by.get(col.invader.id), home = col.invader?.home
put('method', `Sixty animals of each of the ${tried.length} species were set down in year ${yearOf(col.worlds.at(-1)!.time)}, ${tried[0].trial!.length} times each with different landings, and counted ten minutes later. Species still alive in that year got the same treatment, as newcomers in their own world, for comparison.`)
const typical = (l: typeof tried) => Math.round(middle(l.map((s) => mean(s.trial!)))), inOrder = [...tried].sort((a, b) => a.born - b.born), early = inOrder.slice(0, tried.length >> 1), late = inOrder.slice(tried.length >> 1)
/** How often shuffled labels split the counts at least as unevenly as the real ones do. */
function chance(a: typeof tried, b: typeof tried): number {
  const v = [...a, ...b].map((s) => mean(s.trial!)), rng = new Rng(7), k = a.length, wins = () => { let n = 0; for (let i = 0; i < k; i++) for (let j = k; j < v.length; j++) n += v[i] > v[j] ? 1 : v[i] === v[j] ? 0.5 : 0; return Math.abs(n - (k * b.length) / 2) }
  const real = wins(); let hits = 0
  for (let t = 0; t < 4000; t++) { for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [v[i], v[j]] = [v[j], v[i]] } if (wins() >= real) hits++ }
  return hits / 4000
}
const odds = (p: number) => (p < 0.001 ? 'less than one time in a thousand' : `${(p * 100).toFixed(p < 0.095 ? 1 : 0)}% of the time`)
put('finding', `Only ${lost} of ${tries} releases died out. The typical extinct species went from 60 to ${typical(gone)} and the typical living one to ${typical(here)}, though shuffling the labels gives a gap that wide ${odds(chance(gone, here))}. Now split them by age instead. The older half typically ended at ${typical(early)} and the younger half at ${typical(late)}, a gap chance gives ${odds(chance(early, late))}. One extinct species broke the pattern. ${best.name}, a scavenger that hunted now and then, became ${Math.round(mean(best.trial!))}, more than anything alive.`)
put('caption', 'Each dot is a species, placed by the year it first appeared and how many were alive ten minutes after 60 were released, averaged over the tries. Gold is extinct, red is still living.')

const T = col.rows * col.step, W = 720, x = (t: number) => 62 + (t / T) * (W - 86)
const yearMarks = (h: number) => Array.from({ length: Math.floor((yearOf(T) - 1) / 3) + 1 }, (_, i) => `<text x="${x(i * 3 * YEAR_LEN)}" y="${h - 12}" text-anchor="middle">Year ${i * 3 + 1}</text>`).join('')
const rule = (y: number, t: string) => `<path d="M56 ${y}H${W - 10}" class="grid"/><text x="48" y="${y + 5}" text-anchor="end">${t}</text>`
const draw = (id: string, h: number, label: string, body: string) => { const g = document.getElementById(id)!; g.setAttribute('viewBox', `0 0 ${W} ${h}`); g.setAttribute('aria-label', label); g.innerHTML = body }
{
  const H = 380, y = (v: number) => H - 48 - (v / 700) * (H - 78), taken: [number, number][] = []
  const dots = [...tried].sort((a, b) => a.born - b.born).map((s) => {
    const v = y(mean(s.trial!)); let u = x(s.born)
    while (taken.some(([a, b]) => Math.hypot(a - u, b - v) < 14)) u += 3
    taken.push([u, v])
    return `<a href="./#${s.id}"><circle cx="${u}" cy="${v}" r="7" class="${s.died < 0 ? 'here' : 'gone'}"><title>${s.name}: ${s.trial!.join(', ')}</title></circle></a>${s === best ? `<text x="${u + 14}" y="${v + 5}" class="name">${s.name}</text>` : ''}`
  })
  draw('plot', H, `Survivors by species. ${document.getElementById('finding')!.textContent}`, [0, 200, 400, 600].map((v) => rule(y(v), String(v))).join('') + `<path d="M56 ${y(60)}H${W - 10}" class="start"/><text x="${W - 12}" y="${y(60) - 7}" text-anchor="end">60 released</text>` + yearMarks(H) + dots.join(''))
}
if (inv && home) {
  const left = col.invader!.left.map(mean), g = inv.graft && Math.round(mean(inv.graft))
  put('island', `Why was ${inv.name} never common in its own time, when it peaked at ${inv.peak}? It could thrive then too. Set down in each of the ${say(col.worlds.length)} saved ages in turn, 60 became between ${Math.round(Math.min(...left))} and ${Math.round(Math.max(...left))} every time. The difference was where it lived. ${home[0] === home[1] ? `All ${home[1]}` : `${home[0]} of the ${home[1]}`} alive in its saved world were on a single landmass with ${Math.round(home[2] * 100)}% of the planet’s land. Visitors land on several. It was an island species, and the sea protected everyone else.`)
  put('fear', `The first suspect was fear. Each grazer’s brain can be asked directly how hard it would swerve from a hunter at its side. In the first year the answer is nearly as hard as it can, ${col.fear[30].toFixed(2)} out of 1. Through the years without hunters nobody was selected for it, and it faded to ${Math.min(...col.fear).toFixed(2)}. When hunting came back, so did the flinch: ${col.fear.at(-1)!.toFixed(2)} at the end.`)
  if (g) put('graft', `So perhaps today’s prey had simply forgotten to be afraid. To test that, every grazer in the last world was given the danger wiring of year ${yearOf(col.worlds[0].time)}, and ${inv.name} was released again. It became ${g}, against ${Math.round(mean(inv.trial!))} without the change. The lost fear is real, but it is not why the visitor wins.`)
}
{
  const H = 330, a = (v: number) => 150 - ((v - 0.7) / 0.3) * 118, most = Math.max(...col.hunters), b = (v: number) => H - 44 - (v / most) * 92
  const path = (l: number[], f: (v: number) => number) => l.map((v, i) => `${i ? 'L' : 'M'}${x(i * col.step).toFixed(1)} ${f(v).toFixed(1)}`).join('')
  draw('flinch', H, 'Two lines over the same years. How hard grazers swerve from a hunter falls while there are no hunters and rises when they return.',
    rule(a(1), '1.0') + rule(a(0.8), '0.8') + rule(b(0), '0') + rule(b(most), String(most)) + yearMarks(H)
    + `<path d="${path(col.hunters, b)}L${x(T)} ${b(0)}L${x(0)} ${b(0)}Z" class="area"/><path d="${path(col.fear, a)}" class="line"/><text x="66" y="${a(1) - 10}" class="name">How hard grazers swerve</text><text x="66" y="${b(most) - 10}" class="name">Animals able to hunt</text>`)
}
