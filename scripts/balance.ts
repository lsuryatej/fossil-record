// Headless balance harness: runs seeds at full speed and reports population, species and pass/fail.
//   npm run balance -- [--minutes 150] [--cap 5000] [--seeds a,b,c] [--every 10]
import { DT } from '../src/sim/constants';
import { Sim } from '../src/sim/sim';

function arg(name: string, def: string): string {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}
const minutes = Number(arg('minutes', '150'));
const cap = Number(arg('cap', '5000'));
const seeds = arg('seeds', 'aurora,basalt,cinder').split(',');
const every = Number(arg('every', '15'));
const quiet = process.argv.includes('--quiet');

let allPass = true;
for (const seed of seeds) {
  const t0 = performance.now();
  const sim = new Sim(seed, cap);
  const eco = sim.eco;
  const ticks = Math.round((minutes * 60) / DT);
  let minPop = eco.count, maxPop = eco.count, immig = 0, capHits = 0, kills = 0;
  let firstSplit = -1, firstThree = -1;
  const row = (label: string) => {
    const live = eco.book.list.filter((s) => s.extinct < 0 && s.count > 0).sort((a, b) => b.count - a.count);
    let ms = 0, md = 0, mv = 0, mr = 0, gen = 0, pl = 0, n = 0;
    for (let i = 0; i < eco.hi; i++) {
      if (!eco.alive[i]) continue;
      ms += eco.size[i]; md += eco.diet[i]; mv += eco.vmax[i]; mr += eco.sense[i]; gen += eco.gen[i]; n++;
    }
    const w = sim.world;
    let la = 0;
    for (let c = 0; c < w.grid.count; c++) if (w.land[c]) { pl += eco.plant[c] * w.grid.area[c]; la += w.grid.area[c]; }
    console.log(
      `${label.padStart(6)}m pop ${String(eco.count).padStart(5)} b ${String(eco.births).padStart(5)} d ${String(eco.deaths).padStart(5)} k ${String(eco.kills).padStart(4)} mate ${String(eco.matings).padStart(5)} clone ${String(eco.clones).padStart(4)} plant ${(pl / la).toFixed(3)} size ${(ms / n).toFixed(2)} v ${(mv / n).toFixed(2)} sense ${(mr / n).toFixed(1)} diet ${(md / n).toFixed(2)} gen ${(gen / n).toFixed(1)} hunt ${live.filter((s) => s.diet > 0.35).reduce((a, s) => a + s.count, 0)} sp ${live.length} [${live.slice(0, 8).map((s) => `${s.id}:${s.count}`).join(' ')}]`,
    );
    kills += eco.kills;
    eco.births = eco.deaths = eco.kills = eco.matings = eco.clones = 0;
  };
  if (!quiet) console.log(`seed ${seed} cap ${cap}`);
  if (!quiet) row('0');
  for (let t = 1; t <= ticks; t++) {
    sim.step();
    if (eco.count < minPop) minPop = eco.count;
    if (eco.count > maxPop) maxPop = eco.count;
    if (t % 100 === 0) {
      immig += eco.immigrations; eco.immigrations = 0;
      capHits += eco.capHits; eco.capHits = 0;
      const big = eco.book.list.filter((s) => s.extinct < 0 && s.count >= eco.count * 0.05).length;
      const any = eco.book.list.filter((s) => s.extinct < 0 && s.count > 0).length;
      const emerged = eco.book.list.filter((s) => s.extinct < 0 && s.parent > 0 && s.count >= eco.count * 0.05).length;
      if (firstSplit < 0 && eco.book.list.some((s) => s.parent > 0)) firstSplit = (t * DT) / 60;
      if (firstThree < 0 && emerged >= 2) firstThree = (t * DT) / 60;
      void any; void big;
      eco.events.length = 0;
    }
    if (!quiet && t % Math.round((every * 60) / DT) === 0) row(((t * DT) / 60).toFixed(0));
    if (process.argv.includes('--probe') && t % 9000 === 0) console.log('   probe ' + eco.book.probe().map((p) => `${p.id}: n ${p.n} ${p.na}/${p.nb} sep ${p.sep.toFixed(3)} within ${p.within.toFixed(3)} ratio ${(p.within / Math.max(1e-6, p.sep)).toFixed(2)}`).join(' | '));
  }
  if (quiet) kills += eco.kills;
  const big = eco.book.list.filter((s) => s.extinct < 0 && s.count >= eco.count * 0.05);
  const hunters = eco.book.list.filter((s) => s.extinct < 0 && s.diet > 0.35).reduce((a, s) => a + s.count, 0);
  const emergedEnd = big.filter((s) => s.parent > 0).length;
  const pass = minPop >= cap * 0.08 && capHits === 0 && immig === 0 && big.length >= 3 && emergedEnd >= 2;
  allPass &&= pass;
  console.log(
    `${pass ? 'PASS' : 'FAIL'} ${seed}: pop ${minPop}..${maxPop} (end ${eco.count}), species >=5%: ${big.length}, total ever ${eco.book.list.length}, of which emerged ${emergedEnd}, first split ${firstSplit.toFixed(0)}m, two emerged by ${firstThree.toFixed(0)}m, kills ${kills}, hunters ${hunters}, immigration ${immig}, cap hits ${capHits}, ${((performance.now() - t0) / 1000).toFixed(1)}s`,
  );
}
process.exit(allPass ? 0 : 1);
