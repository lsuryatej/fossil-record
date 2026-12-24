// Dev helper: node tools/shot.mjs out.png width height '#hash' wait 'script'. Set CHROME to use an installed browser.
import { existsSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { chromium } from 'playwright'
const local = `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-mac-arm64/chrome-headless-shell`
const [,, out, w = '1440', h = '900', hash = '', wait = '3500', act = ''] = process.argv
rmSync(out, { force: true })
const b = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync(local) ? local : undefined), args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [] })
const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, hasTouch: +w < 800 })
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text().slice(0, 300)))
p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
await p.goto((process.env.URL ?? 'http://localhost:5185/') + hash)
await p.waitForTimeout(+wait)
if (act) { await p.evaluate(act); await p.waitForTimeout(2600) }
await p.screenshot({ path: out })
await b.close()
