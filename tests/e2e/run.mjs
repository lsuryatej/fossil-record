// Drives the real museum in a real browser. Needs `npm run dev` (or set URL=). Pass words to run only matching tests.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { chromium } from 'playwright'
const URL_ = process.env.URL ?? 'http://localhost:5185/'
const local = `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-mac-arm64/chrome-headless-shell`
const only = process.argv.slice(2).join(' ')
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync(local) ? local : undefined), args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [] })
let bad = 0
const ok = (v, why) => { if (!v) throw new Error(why) }
const col = await (await fetch(URL_ + 'collection/collection.json')).json()
const dead = col.species.filter((s) => s.died >= 0 && s.world >= 0).sort((a, b) => b.peak - a.peak)[0]
async function test(name, opts, body) {
  if (only && !name.includes(only)) return
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts }), p = await ctx.newPage(), errors = []
  // Most tests are about someone who has been here before; `fresh` ones meet the explanation.
  if (!opts.fresh) await p.addInitScript(() => localStorage.setItem('fossil-record-explained', '1'))
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()))
  try { await body(p, errors); if (!opts.expectErrors) ok(!errors.length, errors.join(' | ')); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '\n    ', String(e.message).split('\n')[0]) }
  await ctx.close()
}
const still = { reducedMotion: 'reduce' }
const ready = (p) => p.waitForSelector('.home h1')
const alive = (p) => p.waitForFunction(() => document.querySelector('#cliff').style.visibility === 'hidden', null, { timeout: 25000 })

await test('the cliff lays itself down and the lever moves it', {}, async (p) => {
  await p.goto(URL_); await ready(p)
  const at = () => p.$eval('.lever input', (e) => +e.value)
  await p.waitForTimeout(700); const a = await at(); await p.waitForTimeout(1200); const b = await at()
  ok(b > a && a < col.rows, `no movement: ${a} to ${b}`)
  await p.focus('.lever input'); await p.keyboard.press('Home'); ok((await at()) === 0, 'Home did not go to the start')
  await p.keyboard.press('End'); ok((await at()) === col.rows, 'End did not reach the present')
  ok(/Year \d+/.test(await p.textContent('#year')), 'no year shown')
})
await test('tapping a fossil opens that species', still, async (p) => {
  await p.goto(URL_); await ready(p); await p.waitForTimeout(500)
  const at = await p.evaluate((id) => { const m = window.museum, q = m.layout.byId.get(id); return [m.X(q.x), m.Y(q.top, q.x)] }, dead.id)
  await p.mouse.click(...at); await p.waitForSelector('.card h2')
  ok((await p.textContent('.card h2')) === 'Iron Man' && (await p.textContent('.card .latin')) === dead.name, await p.textContent('.card h2'))
})
await test('an extinct animal walks, and its brain is live', still, async (p) => {
  await p.goto(`${URL_}#${dead.id}`); await alive(p); await p.waitForTimeout(1500)
  const look = () => p.evaluate(() => { const m = window.museum.room, e = m.engine, s = e.creatures.slotOf(e.followId); return { kind: e.creatures.species[s], want: m.species, at: [...e.creatures.p1.slice(s * 3, s * 3 + 3)], n: e.creatures.count, brain: e.focus?.brain.length } })
  const a = await look(); await p.waitForTimeout(2500); const b = await look()
  ok(a.kind === dead.id, `following species ${a.kind}`); ok(a.brain === 146, `brain has ${a.brain} weights`)
  ok(a.at.some((v, i) => Math.abs(v - b.at[i]) > 1e-5) || a.at.join() !== b.at.join(), 'it stands still'); ok(b.n > 200, `${b.n} animals`)
})
if (URL_.includes(':5185')) await test('a world resumed in the browser matches the dig, bit for bit', still, async (p) => {
  await p.goto(URL_ + 'about.html')
  const got = await p.evaluate(async (w) => {
    const { Sim } = await import('/src/sim/sim.ts'), { fetchWorld } = await import('/src/museum/room.ts')
    const s = Sim.load(await fetchWorld(w.file)); for (let i = 0; i < 500; i++) s.step(); return s.print()
  }, col.worlds[4])
  ok(got === col.worlds[4].print, `${got}, not ${col.worlds[4].print}`)
})
await test('releasing 60 into the present counts them', still, async (p) => {
  await p.goto(`${URL_}#${dead.id}`); await alive(p)
  await p.click('.visit .chip'); await p.waitForFunction(() => +document.querySelector('.num')?.textContent.replace(',', '') > 5 && document.querySelector('.tally') && !document.querySelector('.busy'), null, { timeout: 25000 })
  const n = await p.$eval('.num', (e) => +e.textContent.replace(',', '')); ok(n > 20 && n < 140, `${n} right after release`)
  ok((await p.evaluate(() => window.museum.room.species)) !== dead.id, 'visitors were not given their own species')
  await p.click('.visit .chip'); await p.waitForSelector('.visit .strong')
})
await test('back, forward, Escape and the arrow keys', still, async (p) => {
  await p.goto(URL_); await ready(p); await p.evaluate((id) => (location.hash = `#${id}`), dead.id); await alive(p)
  const first = await p.textContent('.card h2'); await p.keyboard.press('ArrowRight'); await p.waitForFunction((t) => document.querySelector('.card h2').textContent !== t, first)
  await p.goBack(); await p.waitForFunction((t) => document.querySelector('.card h2').textContent === t, first)
  await p.keyboard.press('Escape'); await p.waitForSelector('.card', { state: 'hidden' }); ok(!(await p.$eval('.home', (e) => e.inert)), 'the cliff stayed locked')
})
await test('the list holds every species and works from the keyboard', still, async (p) => {
  await p.goto(URL_); await ready(p); await p.focus('[data-do=list]'); await p.keyboard.press('Enter')
  ok((await p.$$('.list li')).length === col.species.length, 'wrong number listed')
  await p.keyboard.press('Tab'); await p.keyboard.press('Enter'); await p.waitForSelector('.card h2')
})
await test('phone: nothing spills over and a fossil opens', { ...still, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, async (p) => {
  await p.goto(URL_); await ready(p); await p.waitForTimeout(400)
  const spill = () => p.evaluate(() => [...document.querySelectorAll('#ui *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && getComputedStyle(e).visibility !== 'hidden' && (r.right > innerWidth + 1 || r.left < -1) }).map((e) => e.className || e.tagName))
  ok(!(await spill()).length, `spills: ${await spill()}`)
  const small = await p.$$eval('.home button, .home a', (b) => b.filter((e) => { const h = e.getBoundingClientRect().height; return h && h < 43 }).length); ok(!small, `${small} small targets`)
  await p.evaluate((id) => (location.hash = `#${id}`), dead.id); await alive(p); ok(!(await spill()).length, `card spills: ${await spill()}`)
})
await test('a broken collection says so and can be retried', { ...still, expectErrors: true }, async (p) => {
  let fail = true; await p.route('**/collection.json', (r) => (fail ? r.fulfill({ status: 500, body: '' }) : r.continue()))
  await p.goto(URL_); await p.waitForSelector('[role=alert]'); fail = false; await p.click('.wait button'); await ready(p)
})
await test('a world that will not load says so and can be retried', { ...still, expectErrors: true }, async (p) => {
  let fail = true; await p.route('**/world-*.bin', (r) => (fail ? r.fulfill({ status: 404, body: '' }) : r.continue()))
  await p.goto(`${URL_}#${dead.id}`); await p.waitForSelector('.state [role=alert]'); fail = false; await p.click('.state button'); await alive(p)
})
await test('the page about how it was made opens and leads back', still, async (p) => {
  await p.goto(`${URL_}about.html`); ok((await p.$$('main p')).length > 6, 'too little text'); ok((await p.$$eval('[id]', (e) => e.filter((x) => x.dataset.fill !== undefined && !x.textContent.trim()).length)) === 0, 'an empty figure')
  await p.click('a.home-link'); await ready(p)
})
await test('leaving while the rock is still crumbling gives the cliff back', {}, async (p) => {
  const midway = () => p.waitForFunction(() => { const r = window.museum?.cliff.hole.r; return r > 0.05 && r < 1.5 }, null, { timeout: 25000 })
  const back = async () => { await p.waitForSelector('.card', { state: 'hidden' }); await p.waitForTimeout(2200); const v = await p.evaluate(() => [document.querySelector('#cliff').style.visibility, window.museum.cliff.hole.r]); ok(v[0] !== 'hidden' && v[1] === 0, `left behind: ${v}`) }
  await p.goto(`${URL_}#${dead.id}`); await midway(); await p.keyboard.press('Escape'); await back()
  await p.evaluate((id) => (location.hash = `#${id}`), dead.id); await midway(); await p.click('[data-do=home]'); await back()
  await p.evaluate((id) => (location.hash = `#${id}`), dead.id); await midway(); await p.keyboard.press('ArrowRight'); await alive(p)
  ok(await p.evaluate(() => window.museum.cliff.hole.r > 2), 'the next fossil never opened')
})
await test('without WebGL2 the collection can still be read', still, async (p) => {
  await p.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return k === 'webgl2' ? null : get.call(this, k, ...a) } })
  await p.goto(URL_); await p.waitForSelector('.plain'); ok((await p.$$('.plain li')).length === col.species.length, 'wrong number listed')
})
await test('losing the graphics card for a moment brings the same fossil back', still, async (p) => {
  await p.goto(`${URL_}#${dead.id}`); await alive(p); await p.evaluate(() => (window.before = true))
  await p.evaluate(() => { const x = document.querySelector('#cliff').getContext('webgl2').getExtension('WEBGL_lose_context'); x.loseContext(); setTimeout(() => x.restoreContext(), 300) })
  await p.waitForFunction(() => !window.before, null, { timeout: 15000 }); await alive(p); ok((await p.textContent('.card .latin')) === dead.name, 'another fossil opened')
})
await test('a phone on its side keeps the words off the rock', { ...still, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }, async (p) => {
  await p.goto(URL_); await ready(p); await p.waitForTimeout(400)
  const hit = await p.evaluate(() => { const top = innerHeight * 0.34, boxes = ['h1', '.home nav', '.home output', '.lever'].map((q) => [q, document.querySelector(q).getBoundingClientRect()]); const out = boxes.filter(([q, r]) => q !== '.lever' && r.bottom > top).map(([q]) => q); for (const [q, a] of boxes) for (const [w, b] of boxes) if (q < w && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) out.push(`${q} on ${w}`); return out })
  ok(!hit.length, hit.join(', '))
})
await test('a first visit explains itself, once', { ...still, fresh: true }, async (p) => {
  await p.goto(URL_); await p.waitForSelector('.tell h2'); const text = await p.textContent('.tell')
  const gone = col.species.filter((s) => s.died >= 0).length, all = [0, 1, 2, 3].map((i) => col.species.reduce((a, s) => a + s.ends[i], 0)), sum = all.reduce((a, b) => a + b, 0)
  for (const want of [`${col.species.length} kinds evolved and ${gone} died out`, sum.toLocaleString('en-GB'), `Hunters ${Math.round((all[1] / sum) * 100)}%`]) ok(text.includes(want), `does not say ${want}`)
  ok(await p.evaluate(() => { const m = window.museum, edge = document.querySelector('.tell').offsetWidth; return m.layout.places.every((q) => m.X(q.x) > edge) }), 'the explanation covers fossils')
  await p.hover('.key [data-lift]'); ok(await p.evaluate(() => window.museum.cliff.hover === +document.querySelector('.key [data-lift]').dataset.lift), 'its fossil was not lifted')
  await p.click('[data-do=explore]'); await p.waitForSelector('.tell', { state: 'hidden' }); await p.waitForTimeout(300)
  ok(await p.evaluate(() => window.museum.left === 0 && document.activeElement.dataset.do === 'what'), 'the cliff did not take the room back')
  await p.reload(); await ready(p); ok(!(await p.isVisible('.tell')), 'it explained itself again')
  await p.click('[data-do=what]'); await p.waitForSelector('.tell h2'); await p.keyboard.press('Escape'); await p.waitForSelector('.tell', { state: 'hidden' })
})
await test('a fossil opens straight from the explanation', { ...still, fresh: true }, async (p) => {
  await p.goto(URL_); await p.click('.tell .key a'); await alive(p); ok(!(await p.isVisible('.tell')), 'the explanation stayed'); ok(/Alive again/.test(await p.textContent('.card')), 'the card does not explain itself')
})
await test('a link to one fossil goes straight to it', { ...still, fresh: true }, async (p) => { await p.goto(`${URL_}#${dead.id}`); await p.waitForSelector('.card h2'); ok(!(await p.isVisible('.tell')), 'the explanation is in the way') })
for (const [w, h] of [[1280, 650], [1024, 768], [768, 1024], [390, 844], [360, 640], [844, 390]]) await test(`the explanation fits ${w} by ${h}`, { ...still, fresh: true, viewport: { width: w, height: h } }, async (p) => {
  await p.goto(URL_); await p.waitForSelector('.tell h2'); await p.waitForTimeout(300)
  const over = () => p.evaluate(() => { const see = (e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return r.width && s.visibility !== 'hidden' && s.opacity !== '0' }; return [...document.querySelectorAll('#ui *')].filter((e) => { const r = e.getBoundingClientRect(); return see(e) && !e.closest('svg') && (r.right > innerWidth + 1 || r.left < -1) }).map((e) => e.className || e.tagName) })
  ok(!(await over()).length, `spills: ${await over()}`)
  const b = await p.locator('[data-do=explore]').boundingBox(); ok(b.y + b.height <= h && b.height >= 43, `button at ${b.y}`)
  await p.click('[data-do=explore]'); await p.waitForTimeout(300); ok(!(await over()).length, `home spills: ${await over()}`)
  const clash = await p.evaluate(() => { const seen = ['h1', '.home header p', '.home nav', '.home output'].map((q) => [q, document.querySelector(q).getBoundingClientRect()]).filter(([, r]) => r.width), out = []; const wide = (q, r) => { if (q !== 'h1') return r; const g = document.createRange(); g.selectNodeContents(document.querySelector('h1')); return g.getBoundingClientRect() }
    for (const [q, a0] of seen) for (const [k, b0] of seen) { const a = wide(q, a0), b = wide(k, b0); if (q < k && a.left < b.right && b.left < a.right && a.top < b.bottom - 2 && b.top < a.bottom - 2) out.push(`${q} on ${k}`) } return out })
  ok(!clash.length, clash.join(', '))
})
await browser.close()
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0)
