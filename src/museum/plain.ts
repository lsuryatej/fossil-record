import type { Collection } from './collection'
import { change, count, diet, ending, yearOf } from './story'

/** Every species in words. Shown when the browser has no WebGL2 to draw the cliff with. */
export function plain(col: Collection): string {
  const by = new Map(col.species.map((s) => [s.id, s])), gone = col.species.filter((s) => s.died >= 0).length
  return `<main class="plain"><h1>Fossil record</h1><p>A computer ran a small planet for 13 of its years, and ${count(col.species.length)} kinds of animal evolved there with nobody designing them. ${gone} died out. This browser cannot draw the cliff or the living animals (that needs WebGL2), so here is the collection in words.</p><p><a href="./about.html">How it was made</a></p><ul>${col.species.map((s) => `<li><h2>${s.name}</h2>${s.why ? `<p><i lang="la">${s.latin}</i>. ${s.why}</p>` : ''}<p>${diet(s)}. ${s.died < 0 ? `Year ${yearOf(s.born)} to the end of the record` : `Years ${yearOf(s.born)} to ${yearOf(s.died)}`}. ${count(s.peak)} at its height. ${change(s, by.get(s.parent))} ${ending(s, col)}</p></li>`).join('')}</ul></main>`
}
