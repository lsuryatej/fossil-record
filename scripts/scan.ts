// Looks for a world with a good story: npx tsx scripts/scan.ts minutes seed... [PARAM=value]
import { DT } from '../src/sim/constants'
import { Sim } from '../src/sim/sim'
import { P } from '../src/sim/params'
const [minutes, ...rest] = process.argv.slice(2), seeds = rest.filter((a) => !a.includes('='))
for (const a of rest.filter((a) => a.includes('='))) { const [k, v] = a.split('='); if (!(k in P)) throw new Error(k); (P as Record<string, number>)[k] = +v }
for (const seed of seeds) {
  const t0 = performance.now(), sim = new Sim(seed, 5000), at: string[] = []
  const ticks = Math.round((+minutes * 60) / DT)
  let kills = 0, floor = 0, low = 9e9
  for (let t = 1; t <= ticks; t++) {
    sim.step(); if (t % 100 === 0) { sim.eco.events.length = 0; kills += sim.eco.kills; sim.eco.kills = 0; floor += sim.eco.immigrations; sim.eco.immigrations = 0; low = Math.min(low, sim.eco.count) }
    if (t % 9000 === 0) { const l = sim.eco.book.list.filter((s) => s.extinct < 0); at.push(`${l.length}/${l.filter((s) => s.diet > 0.35).reduce((a, s) => a + s.count, 0)}`) }
  }
  const L = sim.eco.book.list, big = L.filter((s) => s.peak >= 60)
  console.log(`${rest.join(' ')}: ever ${L.length}, peak over 60: ${big.length}, extinct among them ${big.filter((s) => s.extinct >= 0).length}, hunters species ${big.filter((s) => s.diet > 0.35).length}, kills ${kills}, lowest ${low}, immigrants ${floor}, impacts ${sim.impacts.filter((i) => i.time < sim.time).map((i) => (i.time / 60).toFixed(0)).join('/')}, depth ${Math.max(...L.map((s) => { let d = 0, q = s; while (q.parent) { d++; q = sim.eco.book.byId.get(q.parent)! } return d }))}, alive/hunters every 15 min ${at.join(' ')}, ${((performance.now() - t0) / 1000).toFixed(0)}s`)
}
