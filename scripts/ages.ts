// Releases one species into every saved world: npx tsx scripts/ages.ts "Kaleceras magnus" [landings=3]
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import type { Collection } from '../src/museum/collection'
import { release } from '../src/museum/trial'
import { SIM_N } from '../src/sim/constants'
import { dirToCell } from '../src/sim/cubegrid'
import { Sim } from '../src/sim/sim'

const [name, landings = '3'] = process.argv.slice(2), part = process.env.PART, dir = new URL('../public/collection/', import.meta.url)
const col: Collection = JSON.parse(readFileSync(new URL('collection.json', dir), 'utf8')), s = col.species.find((q) => q.name === name)!
const world = (k: number) => new Uint8Array(gunzipSync(readFileSync(new URL(col.worlds[k].file, dir)))).buffer
const jobs = col.worlds.flatMap((_, w) => Array.from({ length: +landings }, (_, k) => [w, k]))

/** Which landmass every cell belongs to (-1 for water), and each one's share of the land. Found by flooding across neighbours. */
function landmasses(sim: Sim): { of: Int32Array; share: number[] } {
  const { grid, land } = sim.world, d = grid.dirs, of = new Int32Array(grid.count).fill(-1), share: number[] = [], step = (Math.PI / 2 / SIM_N) * 1.05
  for (let start = 0; start < grid.count; start++) {
    if (!land[start] || of[start] >= 0) continue
    const k = share.push(0) - 1, todo = [start]; of[start] = k
    while (todo.length) {
      const c = todo.pop()!, x = d[c * 3], y = d[c * 3 + 1], z = d[c * 3 + 2], l = Math.hypot(x, y) || 1, ax = -y / l, ay = x / l
      share[k] += grid.area[c]
      const bx = -z * ay, by = z * ax, bz = x * ay - y * ax
      for (let a = 0; a < 8; a++) {
        const u = Math.cos((a * Math.PI) / 4) * step, v = Math.sin((a * Math.PI) / 4) * step, p = [x + ax * u + bx * v, y + ay * u + by * v, z + bz * v], m = Math.hypot(...p)
        const n = dirToCell(p[0] / m, p[1] / m, p[2] / m, SIM_N)
        if (land[n] && of[n] < 0) { of[n] = k; todo.push(n) }
      }
    }
  }
  const all = share.reduce((a, b) => a + b, 0)
  return { of, share: share.map((v) => v / all) }
}

if (part !== undefined) {
  const from = world(s.world)
  for (let j = +part; j < jobs.length; j += 8) console.log(JSON.stringify([...jobs[j], release(from, s.id, world(jobs[j][0]), 60, 6000, jobs[j][1])]))
} else {
  const rows: number[][] = []
  await Promise.all(Array.from({ length: 8 }, (_, w) => new Promise<void>((done, fail) => {
    const p = spawn('npx', ['tsx', new URL(import.meta.url).pathname, ...process.argv.slice(2)], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, PART: String(w) } })
    let text = ''; p.stdout.on('data', (d) => (text += d))
    p.on('close', (c) => { if (c) return fail(new Error(`worker ${w} failed`)); rows.push(...text.trim().split('\n').map((l) => JSON.parse(l))); done() })
  })))
  const own = Sim.load(world(s.world)), { of, share } = landmasses(own), e = own.eco, on = new Map<number, number>()
  for (let i = 0; i < e.hi; i++) if (e.alive[i] && e.species[i] === s.id) { const k = of[dirToCell(e.px[i], e.py[i], e.pz[i], SIM_N)]; on.set(k, (on.get(k) ?? 0) + 1) }
  const [main, most] = [...on].sort((a, b) => b[1] - a[1])[0], lived = [...on.values()].reduce((a, b) => a + b, 0)
  const now: Collection = JSON.parse(readFileSync(new URL('collection.json', dir), 'utf8'))
  now.invader = { id: s.id, left: col.worlds.map((_, w) => rows.filter((r) => r[0] === w).sort((a, b) => a[1] - b[1]).map((r) => r[2])), home: [most, lived, Math.round((share[main] ?? 0) * 1000) / 1000] }
  console.log(JSON.stringify(now.invader)); writeFileSync(new URL('collection.json', dir), JSON.stringify(now))
}
