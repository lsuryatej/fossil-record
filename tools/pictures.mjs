// Makes the share image and the readme pictures from the running museum.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { chromium } from 'playwright'
const local = `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-mac-arm64/chrome-headless-shell`
const b = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync(local) ? local : undefined), args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [] })
const shot = async (w, h, hash, wait, path, k = 1) => { const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: k }); await p.goto('http://localhost:5185/' + hash); await p.waitForTimeout(wait); await p.screenshot({ path }); await p.close() }
await Promise.all([shot(1600, 840, '', 11500, 'public/og.png', 0.75), shot(1440, 900, '', 11500, 'docs/img/cliff.png'), shot(1440, 900, '#4', 3000, 'docs/img/waking.png')])
await b.close()
