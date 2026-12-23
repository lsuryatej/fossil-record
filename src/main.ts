import '@fontsource-variable/climate-crisis/year.css'
import '@fontsource-variable/atkinson-hyperlegible-next'
import './styles.css'
import { Museum } from './museum/museum'
import type { Collection } from './museum/collection'

const ui = document.getElementById('ui')!
async function open(): Promise<void> {
  ui.innerHTML = '<p class="wait" role="status">Digging</p>'
  try {
    const r = await fetch('./collection/collection.json')
    if (!r.ok) throw new Error()
    const col: Collection = await r.json()
    await Promise.race([document.fonts.load('40px "Climate Crisis Variable"'), new Promise((k) => setTimeout(k, 1500))])
    ;(window as unknown as Record<string, unknown>).museum = new Museum(col, ui)
  } catch (e) {
    console.error(e)
    ui.innerHTML = '<div class="wait" role="alert"><p>The collection did not load.</p><button>Try again</button></div>'
    ui.querySelector('button')!.onclick = () => void open()
  }
}
void open()
