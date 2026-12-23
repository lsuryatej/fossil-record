// Diagnostic: energy budget of grazers and hunters over the first minutes.
import { SIM_N } from '../src/sim/constants';
import { dirToCell } from '../src/sim/cubegrid';
import { Sim } from '../src/sim/sim';

const sim = new Sim(process.argv[2] ?? 'aurora', 5000);
const eco = sim.eco;
function row(label: string): void {
  for (const hunters of [false, true]) {
    let n = 0, e = 0, thrust = 0, plant = 0, still = 0, tm = 0, age = 0, ready = 0, prey = 0, mate = 0, v = 0;
    for (let i = 0; i < eco.hi; i++) {
      if (!eco.alive[i] || (eco.diet[i] > 0.35) !== hunters) continue;
      n++;
      e += eco.energy[i] / eco.emax[i];
      thrust += eco.thrust[i];
      v += eco.speed[i];
      const c = dirToCell(eco.px[i], eco.py[i], eco.pz[i], SIM_N);
      plant += eco.plant[c];
      if (eco.speed[i] === 0) still++;
      const dT = (eco.tempNow[c] - eco.therm[i]) / 0.3;
      tm += Math.min(3, 2.2 * dT * dT);
      age += eco.age[i];
      if (eco.flags[i] & 8) ready++;
      if (eco.tPrey[i] >= 0) prey++;
      if (eco.tMate[i] >= 0) mate++;
    }
    if (!n) { console.log(`${label} ${hunters ? 'hunters' : 'grazers'}: none`); continue; }
    console.log(
      `${label} ${hunters ? 'hunters' : 'grazers'} n ${n} energy ${(e / n).toFixed(2)} thrust ${(thrust / n).toFixed(2)} v ${(v / n).toFixed(2)} plantHere ${(plant / n).toFixed(3)} blocked ${(still / n * 100).toFixed(0)}% thermal +${(tm / n * 100).toFixed(0)}% age ${(age / n).toFixed(0)} ready ${(ready / n * 100).toFixed(0)}% seesPrey ${(prey / n * 100).toFixed(0)}% seesMate ${(mate / n * 100).toFixed(0)}%`,
    );
  }
  console.log(`   births ${eco.births} deaths ${eco.deaths} kills ${eco.kills} matings ${eco.matings} clones ${eco.clones}`);
  eco.births = eco.deaths = eco.kills = eco.matings = eco.clones = 0;
}
row('  0s');
for (let t = 1; t <= 6000; t++) {
  sim.step();
  if (t % 600 === 0) row(`${String(t / 10).padStart(3)}s`);
}
