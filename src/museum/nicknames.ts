import type { Collection } from './collection'

/**
 * A name people already know for each kind on the cliff, and why it fits. Keyed by the Latin name the dig gave it, so a
 * different history simply falls back to Latin. tests/nicknames.test.ts checks every reason against the record.
 */
export const NICKNAMES: Record<string, [name: string, why: string]> = {
  'Pholedon torridus': ['Zeus', 'Here from the start. Six other kinds split from it, and no kind was ever more numerous.'],
  'Daxophagus ferox': ['Mufasa', 'The first hunter. Gone by the end of year 2, but two other kinds came from it.'],
  'Pholedon borealis': ['Captain America', 'Fonder of the cold than its parent. It turned up in year 1 and is still going.'],
  'Daxophagus rapax': ['Hannibal Lecter', 'Ate more meat than any other kind.'],
  'Kaleceras magnus': ['Wonder Woman', 'Lived cut off on one landmass. Set loose in the last year, 60 became 632, more than any other kind.'],
  'Pholedon glacialis': ['Olaf', 'Not made for today. Released into the last year, it melted away in 6 of 8 tries.'],
  'Pholedon magnus': ['King Kong', 'The biggest of them all, and hunters were what killed it most often.'],
  'Pholedon hibernus': ['Elsa', 'No other kind likes the cold as much.'],
  'Pholedon tardus': ['Master Oogway', 'Slow, and never more than 103 at once. Ten years on, it is still here.'],
  'Pholedon aestivus': ['Iron Man', 'Grew to 668 and died out in year 11. Three other kinds came from it.'],
  'Pholedon caecus': ['Daredevil', 'Senses half as sharp as its parent’s, but quicker, and still here.'],
  'Hespiphagus vigilans': ['Ned Stark', 'Sharper senses than its parent, yet heat and cold still killed 70% of them.'],
  'Kaleceras caecus': ['Forrest Gump', 'Barely senses a thing, and just keeps running.'],
  'Gavegnathus torridus': ['Garfield', 'The slowest of all, and very fond of a warm spot.'],
  'Pholedon vigilans': ['Spider-Man', 'Sharper senses than its parent, and quicker too.'],
  'Zanuceras caecus': ['Patrick Star', 'The dullest senses of all, and doing fine.'],
  'Pholedon meridianus': ['Kenny', 'Gone in under a year. There were never more than 42.'],
  'Gavegnathus celer': ['Jon Snow', 'Died out in year 13. Brought back, 60 became 267.'],
  'Pholedon obtusus': ['Homer Simpson', 'Notices almost nothing, and there were 809 of them at the height.'],
  'Gavegnathus caecus': ['Joey Tribbiani', 'Always hungry. Hunger caused 69% of its deaths.'],
  'Kaleceras borealis': ['Sonic', 'The fastest of them all.'],
  'Pholedon lentus': ['Eeyore', 'Slower than its parent, and gone in about two years.'],
  'Gavegnathus borealis': ['Lisa Simpson', 'Eats less meat than any other kind.'],
  'Pholedon celer': ['Anakin', 'Quicker than its parent and gone in under a year. Its only child was Darth Vader.'],
  'Pholedon surdus': ['Mr. Bean', 'Slow, notices very little, and gets by anyway.'],
  'Rudugnathus ferox': ['Darth Vader', 'Came from plant eaters and got a taste for meat.'],
  'Pholedon volans': ['Buzz Lightyear', 'Bigger and faster than its parent.'],
  'Caelepelta ferox': ['Kylo Ren', 'Darth Vader’s fiercest child. Gone in under a year.'],
  'Pholedon vulgaris': ['Bilbo', 'The only kind that dies of old age more than anything else.'],
  'Wyrudromeus tardus': ['Luke', 'Darth Vader’s child. Set down in the last year, it does better than Vader.'],
  'Zanuceras torridus': ['SpongeBob', 'Patrick Star’s only child, and one of the newest here.'],
  'Rudugnathus magnus': ['Leia', 'Darth Vader’s child, still here along with Luke.'],
}

/** Gives every kind its familiar name and keeps the Latin beside it. */
export function dub(col: Collection): Collection {
  for (const s of col.species) {
    const known = NICKNAMES[s.name]
    s.latin = s.name
    if (known) [s.name, s.why] = known
  }
  return col
}
