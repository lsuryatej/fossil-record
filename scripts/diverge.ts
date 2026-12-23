// Diagnostic: how far apart are populations on different landmasses, in genome distance?
import { DT, FINE_N, R, SIM_N } from '../src/sim/constants';
import { dirToCell } from '../src/sim/cubegrid';
import { FUNCTIONAL, NG, NW, brainDist, geneDist, genomeDist } from '../src/sim/genome';
import { P } from '../src/sim/params';
import { Rng } from '../src/sim/rng';
import { Sim } from '../src/sim/sim';

const seed = process.argv[2] ?? 'aurora';
const minutes = Number(process.argv[3] ?? 150);
const sim = new Sim(seed, 5000);
const eco = sim.eco;
const w = sim.world;

// Landmasses: flood fill over sim cells that are walkable (land or wadeable shallows).
const comp = new Int32Array(w.grid.count).fill(-1);
const walk = (c: number) => w.elev[c] > -P.WADE_DEPTH;
const step = (2.6 / R);
let nComp = 0;
for (let s = 0; s < w.grid.count; s++) {
  if (comp[s] >= 0 || !walk(s)) continue;
  const stack = [s];
  comp[s] = nComp;
  while (stack.length) {
    const c = stack.pop()!;
    const x = w.grid.dirs[c * 3], y = w.grid.dirs[c * 3 + 1], z = w.grid.dirs[c * 3 + 2];
    for (const [ox, oy, oz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const n = dirToCell(x + ox * step, y + oy * step, z + oz * step, SIM_N);
      if (comp[n] < 0 && walk(n)) { comp[n] = nComp; stack.push(n); }
    }
  }
  nComp++;
}

function report(label: string): void {
  const groups = new Map<number, number[]>();
  for (let i = 0; i < eco.hi; i++) {
    if (!eco.alive[i]) continue;
    const c = comp[dirToCell(eco.px[i], eco.py[i], eco.pz[i], SIM_N)];
    let g = groups.get(c);
    if (!g) groups.set(c, (g = []));
    g.push(i);
  }
  const big = [...groups.entries()].filter(([, g]) => g.length >= 30).sort((a, b) => b[1].length - a[1].length);
  const rng = new Rng(7);
  const cents = big.map(([id, g]) => {
    const cg = new Float32Array(NG), cw = new Float32Array(NW);
    for (const i of g) {
      for (let k = 0; k < NG; k++) cg[k] += eco.genes[i * NG + k] / g.length;
      for (let k = 0; k < NW; k++) cw[k] += eco.brain[i * NW + k] / g.length;
    }
    let pd = 0, pg = 0, pb = 0;
    const S = 400;
    for (let s = 0; s < S; s++) {
      const a = g[rng.int(g.length)], b = g[rng.int(g.length)];
      pd += genomeDist(eco.genes, a * NG, eco.brain, a * NW, eco.genes, b * NG, eco.brain, b * NW);
      pg += geneDist(eco.genes, a * NG, eco.genes, b * NG);
      pb += brainDist(eco.brain, a * NW, eco.brain, b * NW);
    }
    return { id, n: g.length, cg, cw, pair: pd / S, pg: pg / S, pb: pb / S };
  });
  console.log(`--- ${label}: ${eco.count} agents, ${groups.size} occupied landmasses, ${big.length} with >=30`);
  for (const c of cents) {
    console.log(
      `  mass ${String(c.id).padStart(3)} n=${String(c.n).padStart(4)} within pair D ${c.pair.toFixed(3)} (genes ${c.pg.toFixed(3)}, brain ${c.pb.toFixed(3)})  genes ${FUNCTIONAL.map((k) => c.cg[k].toFixed(2)).join(' ')}`,
    );
  }
  const rows: string[] = [];
  for (let a = 0; a < cents.length; a++) {
    rows.push('  ' + cents.map((b, j) => (j <= a ? '     ' : genomeDist(cents[a].cg, 0, cents[a].cw, 0, b.cg, 0, b.cw, 0).toFixed(3))).join(' '));
  }
  console.log(' centroid D between landmasses:\n' + rows.join('\n'));
}

const ticks = Math.round((minutes * 60) / DT);
for (let t = 1; t <= ticks; t++) {
  sim.step();
  if (t % Math.round(ticks / 3) === 0) report(`${((t * DT) / 60).toFixed(0)} min`);
}
void FINE_N;
