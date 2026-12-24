// Pictures of a first visit at several sizes: node tools/first.mjs outdir
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { chromium } from 'playwright'
const local = `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-mac-arm64/chrome-headless-shell`, out = process.argv[2]; mkdirSync(out, { recursive: true })
const b = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync(local) ? local : undefined), args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [] })
await Promise.all([[1440, 900], [1024, 768], [390, 844], [360, 640], [844, 390]].map(async ([w, h]) => {
  const p = await b.newPage({ viewport: { width: w, height: h }, reducedMotion: 'reduce', hasTouch: w < 900 }), snap = (n) => p.screenshot({ path: `${out}/${w}-${n}.png` })
  p.on('pageerror', (e) => console.log('PAGEERROR', w, e.message))
  await p.goto(process.env.URL ?? 'http://localhost:5185/'); await p.waitForSelector('.tell h2'); await p.waitForTimeout(900); await snap('1tell')
  await p.evaluate(() => (document.querySelector('.words').scrollTop = 1e5)); await snap('2numbers')
  await p.click('[data-do=explore]'); await p.waitForTimeout(500); await snap('3home')
}))
await b.close()
