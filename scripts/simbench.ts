// Sim cost per tick at a forced population: seeds a rich world and times ticks once it is crowded.
import { Sim } from '../src/sim/sim';
for (const target of [2000, 5000]) {
  const sim = new Sim('aurora', target * 2);
  // Let the population grow towards its capacity.
  let t = 0;
  while (sim.eco.count < target && t < 30000) { sim.step(); t++; }
  const n0 = sim.eco.count;
  const t0 = performance.now();
  let sum = 0;
  const N = 600;
  for (let i = 0; i < N; i++) { sim.step(); sum += sim.eco.count; }
  const ms = (performance.now() - t0) / N;
  console.log(`target ${target}: reached ${n0} after ${t} ticks, mean pop ${(sum / N).toFixed(0)}, ${ms.toFixed(2)} ms/tick -> max speed ${(1000 / ms / 10).toFixed(0)}x on one core`);
}
