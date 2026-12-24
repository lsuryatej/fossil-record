import { DAY_LEN, YEAR_LEN } from '../sim/constants'
import type { Collection, Specimen } from './collection'

export const yearOf = (time: number) => Math.floor(time / YEAR_LEN) + 1
const pick = <T>(list: [number, T][]) => list.sort((a, b) => b[0] - a[0])[0]
const days = (sec: number) => { const n = Math.max(1, Math.round(sec / DAY_LEN)); return n === 1 ? 'a day' : `${n} days` }
export const count = (n: number) => n.toLocaleString('en-GB')
export const diet = (s: Specimen) => (s.diet > 0.35 ? 'Hunter' : s.diet > 0.22 ? 'Grazer that scavenges' : 'Grazer')

/** How a species differed from the one it came from, in words. */
export function change(s: Specimen, p?: Specimen): string {
  if (!p) return s.id <= 2 ? 'One of the two kinds the world began with.' : 'Arrived from outside after a collapse.'
  const list: [number, string][] = [
    [s.size - p.size, 'larger'], [p.size - s.size, 'smaller'], [s.speed - p.speed, 'faster'], [p.speed - s.speed, 'slower'],
    [s.sense - p.sense, 'sharper-sensed'], [p.sense - s.sense, 'duller-sensed'], [s.therm - p.therm, 'fonder of heat'], [p.therm - s.therm, 'fonder of cold'], [s.diet - p.diet, 'keener on meat'], [p.diet - s.diet, 'less keen on meat'],
  ]
  const top = list.sort((a, b) => b[0] - a[0]).filter((x) => x[0] > 0.025).slice(0, 2).map((x) => x[1])
  return top.length ? `Split from ${p.name}: ${top.join(' and ')}.` : `Split from ${p.name}, with much the same body and a different mind.`
}

const HOW = ['hunger', 'hunters', 'heat or cold', 'old age']
/** What killed its members, and what else was going on when the last one went. */
export function ending(s: Specimen, col: Collection): string {
  const all = s.ends.reduce((a, b) => a + b, 0), [n, how] = pick(s.ends.map((v, i) => [v, HOW[i]] as [number, string]))
  const most = all ? `The most common cause of death was ${how} (${Math.round((n / all) * 100)}%).` : ''
  if (s.died < 0) return `Still alive when the record stops. ${most}`
  const hit = col.impacts.find((i) => s.died > i.time && s.died - i.time < 6 * DAY_LEN)
  const daughters = col.species.filter((q) => q.parent === s.id && q.died < 0).length
  const when = hit ? `The last one died ${days(s.died - hit.time)} after an impact darkened the sky.` : `The last one died in year ${yearOf(s.died)}.`
  return `${when} ${most}${daughters ? ` Its line lives on in ${daughters === 1 ? 'a daughter species' : `${daughters} daughter species`}.` : ''}`
}

export const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length
/** What sixty released today came to in the recorded tries, and what that means beside a typical living kind. */
export function trial(s: Specimen, living: number): string {
  if (!s.trial) return ''
  const lost = s.trial.filter((n) => !n).length, m = Math.round(mean(s.trial)), alive = s.died < 0
  const so = m < 60 ? 'So it shrinks: today does not suit it.' : m < living * 0.9 ? 'So it holds on, but grows less than most.' : m <= living * 1.1 ? 'So it does about as well as most.' : 'So it does better than most.'
  return `In ${s.trial.length} recorded tries, 60 became ${count(m)} on average after ten minutes${lost ? `, and died out ${lost === 1 ? 'once' : `${lost} times`}` : ''}. A typical living kind reaches ${count(living)}. ${alive && m < 60 ? 'So starting again from 60 is hard for it.' : so}`
}
