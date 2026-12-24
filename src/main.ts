import '@fontsource-variable/climate-crisis/year.css'
import '@fontsource-variable/atkinson-hyperlegible-next'
import './styles.css'
import { Museum } from './museum/museum'
import type { Collection } from './museum/collection'
import { dub } from './museum/nicknames'
import { plain } from './museum/plain'

const ui = document.getElementById('ui')!
async function open(): Promise<void> {
  ui.innerHTML = '<p class="wait" role="status">Digging</p>'
  try {
    const r = await fetch('./collection/collection.json')
    if (!r.ok) throw new Error()
    const col = dub(await r.json() as Collection)
    if (!document.createElement('canvas').getContext('webgl2')) { ui.innerHTML = plain(col); return }
    await Promise.race([document.fonts.load('40px "Climate Crisis Variable"'), new Promise((k) => setTimeout(k, 1500))])
    ;(window as unknown as Record<string, unknown>).museum = new Museum(col, ui)
  } catch (e) {
    console.error(e)
    ui.innerHTML = '<div class="wait" role="alert"><p>The collection did not load.</p><button>Try again</button></div>'
    ui.querySelector('button')!.onclick = () => void open()
  }
}
void open()
// Phones take the graphics card back from pages in the background. The address remembers which fossil was open, so start afresh.
for (const id of ['cliff', 'live']) {
  const cv = document.getElementById(id)!
  cv.addEventListener('webglcontextlost', (e) => e.preventDefault())
  cv.addEventListener('webglcontextrestored', () => location.reload())
}
