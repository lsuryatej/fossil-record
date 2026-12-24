import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Collection, Specimen } from '../src/museum/collection'
import { NICKNAMES, dub } from '../src/museum/nicknames'
import { mean, yearOf } from '../src/museum/story'
import { YEAR_LEN } from '../src/sim/constants'

const col = dub(JSON.parse(readFileSync(new URL('../public/collection/collection.json', import.meta.url), 'utf8')) as Collection)
const all = col.species, end = col.rows * col.step
const the = (n: string) => all.find((s) => s.name === n)!, parent = (n: string) => all.find((s) => s.id === the(n).parent)!
const kids = (n: string) => all.filter((s) => s.parent === the(n).id).map((s) => s.name).sort()
const most = (f: (s: Specimen) => number) => [...all].sort((a, b) => f(b) - f(a))[0].name
const back = (n: string) => Math.round(mean(the(n).trial!)), share = (n: string, i: number) => Math.round((the(n).ends[i] / the(n).ends.reduce((a, b) => a + b)) * 100)
const years = (n: string) => ((the(n).died < 0 ? end : the(n).died) - the(n).born) / YEAR_LEN, lives = (n: string) => the(n).died < 0
const chief = (s: Specimen) => s.ends.indexOf(Math.max(...s.ends))
const [HUNGER, HUNTED, WEATHER, AGE] = [0, 1, 2, 3]

describe('the familiar names', () => {
  it('cover every kind once, and keep the Latin', () => {
    expect(all.filter((s) => !s.why).map((s) => s.name)).toEqual([])
    expect(Object.keys(NICKNAMES).length).toBe(all.length)
    expect(new Set(all.map((s) => s.name)).size).toBe(all.length)
    for (const s of all) expect(NICKNAMES[s.latin!][0]).toBe(s.name)
  })
  it('fit what the record says', () => {
    const fits: Record<string, boolean> = {
      'Zeus': !the('Zeus').parent && kids('Zeus').length === 6 && most((s) => s.peak) === 'Zeus',
      'Mufasa': !the('Mufasa').parent && the('Mufasa').diet > 0.35 && yearOf(the('Mufasa').died) === 2 && kids('Mufasa').length === 2,
      'Captain America': the('Captain America').therm < parent('Captain America').therm && yearOf(the('Captain America').born) === 1 && lives('Captain America'),
      'Hannibal Lecter': most((s) => s.diet) === 'Hannibal Lecter',
      'Wonder Woman': col.invader!.id === the('Wonder Woman').id && col.invader!.home[0] === col.invader!.home[1] && back('Wonder Woman') === 632 && most((s) => mean(s.trial!)) === 'Wonder Woman',
      'Olaf': the('Olaf').trial!.length === 8 && the('Olaf').trial!.filter((n) => !n).length === 6,
      'King Kong': most((s) => s.size) === 'King Kong' && chief(the('King Kong')) === HUNTED,
      'Elsa': most((s) => -s.therm) === 'Elsa',
      'Master Oogway': the('Master Oogway').speed < 0.3 && the('Master Oogway').peak === 103 && years('Master Oogway') > 10 && lives('Master Oogway'),
      'Iron Man': the('Iron Man').peak === 668 && yearOf(the('Iron Man').died) === 11 && kids('Iron Man').length === 3,
      'Daredevil': Math.abs(the('Daredevil').sense / parent('Daredevil').sense - 0.5) < 0.06 && the('Daredevil').speed > parent('Daredevil').speed && lives('Daredevil'),
      'Ned Stark': the('Ned Stark').sense > parent('Ned Stark').sense && share('Ned Stark', WEATHER) === 70,
      'Forrest Gump': the('Forrest Gump').sense < 0.08 && the('Forrest Gump').speed > 0.7 && lives('Forrest Gump'),
      'Garfield': most((s) => -s.speed) === 'Garfield' && the('Garfield').therm > 0.9,
      'Spider-Man': the('Spider-Man').sense > parent('Spider-Man').sense && the('Spider-Man').speed > parent('Spider-Man').speed,
      'Patrick Star': most((s) => -s.sense) === 'Patrick Star' && lives('Patrick Star'),
      'Kenny': years('Kenny') < 1 && the('Kenny').peak === 42 && most((s) => -s.peak) === 'Kenny',
      'Jon Snow': yearOf(the('Jon Snow').died) === 13 && back('Jon Snow') === 267,
      'Homer Simpson': the('Homer Simpson').sense < 0.08 && the('Homer Simpson').peak === 809,
      'Joey Tribbiani': share('Joey Tribbiani', HUNGER) === 69,
      'Sonic': most((s) => s.speed) === 'Sonic',
      'Eeyore': the('Eeyore').speed < parent('Eeyore').speed && Math.round(years('Eeyore')) === 2,
      'Lisa Simpson': most((s) => -s.diet) === 'Lisa Simpson',
      'Anakin': the('Anakin').speed > parent('Anakin').speed && years('Anakin') < 1 && kids('Anakin').join() === 'Darth Vader',
      'Mr. Bean': the('Mr. Bean').speed < 0.3 && the('Mr. Bean').sense < 0.08 && lives('Mr. Bean'),
      'Darth Vader': parent('Darth Vader').diet < 0.1 && the('Darth Vader').diet > 0.22,
      'Buzz Lightyear': the('Buzz Lightyear').size > parent('Buzz Lightyear').size && the('Buzz Lightyear').speed > parent('Buzz Lightyear').speed,
      'Kylo Ren': kids('Darth Vader').join() === 'Kylo Ren,Leia,Luke' && the('Kylo Ren').diet > Math.max(the('Luke').diet, the('Leia').diet) && years('Kylo Ren') < 1 && !lives('Kylo Ren'),
      'Bilbo': all.filter((s) => chief(s) === AGE).map((s) => s.name).join() === 'Bilbo',
      'Luke': back('Luke') > back('Darth Vader') && lives('Luke'),
      'SpongeBob': kids('Patrick Star').join() === 'SpongeBob' && yearOf(the('SpongeBob').born) === 13,
      'Leia': lives('Leia'),
    }
    expect(Object.keys(fits).sort()).toEqual(all.map((s) => s.name).sort())
    expect(Object.entries(fits).filter(([, ok]) => !ok).map(([n]) => n)).toEqual([])
  })
})
