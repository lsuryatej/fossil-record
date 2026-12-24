import '@fontsource-variable/climate-crisis/year.css'
import '@fontsource-variable/atkinson-hyperlegible-next'
import './styles.css'
import './about.css'
import type { Collection, Specimen } from './museum/collection'
import { mean, yearOf } from './museum/story'
import { median } from './museum/odds'
import { dub } from './museum/nicknames'
import { YEAR_LEN } from './sim/constants'

const col: Collection = dub(await (await fetch('./collection/collection.json')).json())
const put = (id: string, text: string) => (document.getElementById(id)!.textContent = text)
const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen']
const say = (n: number) => words[n] ?? String(n)
const by = new Map(col.species.map((s) => [s.id, s]))

put('years', say(Math.round((col.rows * col.step) / YEAR_LEN))) // how long it ran, not which year it stopped in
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

const tried = col.species.filter((s) => s.trial), fails = (l: typeof tried) => l.reduce((a, s) => a + s.trial!.filter((n) => !n).length, 0), tries = tried.reduce((a, s) => a + s.trial!.length, 0)
const gone = tried.filter((s) => s.died >= 0), here = tried.filter((s) => s.died < 0), top = [...tried].sort((a, b) => mean(b.trial!) - mean(a.trial!))
const best = top[0], inv = col.invader && by.get(col.invader.id), home = col.invader?.home, few = tried.filter((s) => s.stock! < 60)
const typical = (l: typeof tried) => Math.round(median(l.map((s) => mean(s.trial!)))), half = Math.ceil(gone.length / 2), percent = (p: number) => (p * 100).toFixed(p < 0.1 ? 1 : 0) + '%'
put('method', `Sixty animals of each of the ${tried.length} species were set down in year ${yearOf(col.worlds.at(-1)!.time)}, ${tried[0].trial!.length} times each with different landings, and counted ten minutes later. Extinct species came from the saved age they were most common in. Species still alive came from that same last year, as newcomers in their own world, for comparison. Where fewer than sixty were alive to copy, as for ${say(few.length)} species, some were set down twice or more.`)
put('finding', `Mostly not as well as the animals that replaced them. The typical extinct species went from 60 to ${typical(gone)}, the typical living one to ${typical(here)}. ${fails(here) ? `Of ${tries} releases ${fails(tried)} died out, ${fails(gone)} of them extinct species` : `Only ${fails(tried)} of ${tries} releases died out, and all of them were extinct species`}. Shuffling the labels gives so large a difference in ranks ${percent(col.odds!.ranks)} of the time. The older extinct species did worst: the first ${say(half)} to appear typically ended at ${typical(gone.slice(0, half))}, the rest at ${typical(gone.slice(half))}. Then there is ${best.name}, which became ${Math.round(mean(best.trial!))}, more than anything alive.`)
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
  const x = col.invader!, left = x.left.map(mean), free = Math.round(mean(inv.trial!)), kept = Math.round(mean(x.kept.present)), share = Math.round(home[2] * 100)
  put('island', `${inv.name} arrived as a scavenger. About ${x.hunters[0]} of the 60 could hunt; ten minutes later ${x.hunters[1]} of ${x.hunters[2]} could. So why was it never common in its own time, when it peaked at ${inv.peak}? Not because the times were harder. Set down in each of the ${say(col.worlds.length)} saved ages in turn, 60 became between ${Math.round(Math.min(...left))} and ${Math.round(Math.max(...left))} on average, its own age included.`)
  put('kept', `The difference was the sea. ${home[0] === home[1] ? `All ${home[1]}` : `${home[0]} of the ${home[1]}`} alive in its saved world were on a single landmass with ${share}% of the planet’s land. To test that, the visitors were released again but only onto that landmass. In the last year they averaged ${kept} instead of ${free}, close to the same ${share}% share. In their own time, with their own kind already there, they averaged ${Math.round(mean(x.kept.own))}.`)
  // The longest stretch without hunters, found above.
  const low = Math.min(...col.fear)
  put('fear', `Another suspect was fear. Each grazer’s brain can be asked directly how hard it would swerve from a hunter at its side. In the first year the answer is nearly as hard as it can, ${col.fear[30].toFixed(2)} out of 1. It had slipped to ${col.fear[gap[0]].toFixed(2)} by the time the last hunters went, and fell to ${low.toFixed(2)} in the years without them. When hunting came back, so did the flinch: ${col.fear.at(-1)!.toFixed(2)} at the end.`)
  if (inv.graft && col.graftFear) put('graft', `Had today’s prey forgotten to be afraid, and was that why ${inv.name} did so well? It seems not. It averaged ${Math.round(left[0])} in the first saved age, where fear was at its height. Giving every grazer of the last year the danger senses of year ${yearOf(col.worlds[0].time)} only moved the average flinch from ${col.graftFear[0].toFixed(2)} to ${col.graftFear[1].toFixed(2)}, so that is a mild test, but it changed nothing either: ${Math.round(mean(inv.graft))} against ${free}.`)
}
{
  const H = 330, a = (v: number) => 150 - ((v - 0.7) / 0.3) * 118, most = Math.max(...col.hunters), b = (v: number) => H - 44 - (v / most) * 92
  const path = (l: number[], f: (v: number) => number) => l.map((v, i) => `${i ? 'L' : 'M'}${x(i * col.step).toFixed(1)} ${f(v).toFixed(1)}`).join('')
  draw('flinch', H, 'Two lines over the same years. How hard grazers swerve from a hunter falls while there are no hunters and rises when they return.',
    rule(a(1), '1.0') + rule(a(0.8), '0.8') + rule(b(0), '0') + rule(b(most), String(most)) + yearMarks(H)
    + `<path d="${path(col.hunters, b)}L${x(T)} ${b(0)}L${x(0)} ${b(0)}Z" class="area"/><path d="${path(col.fear, a)}" class="line"/><text x="66" y="${a(1) - 10}" class="name">How hard grazers swerve</text><text x="66" y="${b(most) - 10}" class="name">Animals able to hunt</text>`)
}
