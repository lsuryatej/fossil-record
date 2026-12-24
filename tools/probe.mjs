// node tools/probe.mjs '#2' ms: what is the camera following?
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { chromium } from 'playwright'
const local = `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-mac-arm64/chrome-headless-shell`
const b = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync(local) ? local : undefined), args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [] })
const p = await b.newPage({ viewport: { width: 1200, height: 800 } })
p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
await p.goto('http://localhost:5185/' + process.argv[2])
for (let i = 0; i < 6; i++) {
  await p.waitForTimeout(+process.argv[3])
  console.log(JSON.stringify(await p.evaluate(() => {
    const r = window.museum.room, e = r.engine; if (!e) return 'no engine'
    const c = e.creatures, s = c.slotOf(e.followId), kin = [...c.species].filter((v, i) => c.ids[i] && v === r.species).length, sun = e.planet.uniforms.uSunDir.value
    return { t: +e.simTime.toFixed(1), speed: e.simSpeed, wanted: r.wanted, follow: e.followId, slot: s, kin, all: c.count, alive: e.focus?.alive, energy: e.focus?.energy, alt: e.rig.alt, size: s >= 0 ? c.a[s * 4] : 0, sun: s >= 0 ? +(c.p1[s * 3] * sun.x + c.p1[s * 3 + 1] * sun.y + c.p1[s * 3 + 2] * sun.z).toFixed(2) : 0, state: document.querySelector('.state')?.textContent, fps: Math.round(e.stats().fps) }
  })))
}
await b.close()
