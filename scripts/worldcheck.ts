// Quick sanity check of world generation: timing, land fraction, elevation and climate ranges.
import { Sim } from '../src/sim/sim';
import { renderHeight } from '../src/sim/world';

for (const seed of process.argv.slice(2).length ? process.argv.slice(2) : ['aurora', 'basalt', 'cinder']) {
  const t0 = performance.now();
  const sim = new Sim(seed);
  const t1 = performance.now();
  renderHeight(sim.world.terrain, 256);
  const t2 = performance.now();
  const w = sim.world;
  let landA = 0, total = 0, maxE = -9, minE = 9, fert = 0, cloud = 0, soil = 0, nLand = 0;
  for (let c = 0; c < w.grid.count; c++) {
    total += w.grid.area[c];
    if (w.land[c]) { landA += w.grid.area[c]; fert += w.fertility[c]; soil += sim.weather.soil[c]; nLand++; }
    maxE = Math.max(maxE, w.elev[c]); minE = Math.min(minE, w.elev[c]);
    cloud += sim.weather.cloud[c] * w.grid.area[c];
  }
  for (let i = 0; i < 3000; i++) sim.step();
  let cloud2 = 0, soil2 = 0;
  for (let c = 0; c < w.grid.count; c++) { cloud2 += sim.weather.cloud[c] * w.grid.area[c]; if (w.land[c]) soil2 += sim.weather.soil[c]; }
  console.log(
    `${seed}: sim ${(t1 - t0).toFixed(0)}ms, height ${(t2 - t1).toFixed(0)}ms, land ${(landA / total * 100).toFixed(1)}%, area ${(total / (4 * Math.PI * 1e4)).toFixed(3)} of sphere, elev ${minE.toFixed(2)}..${maxE.toFixed(2)}, fertility ${(fert / nLand).toFixed(2)}, cloud ${(cloud / total).toFixed(2)} -> ${(cloud2 / total).toFixed(2)}, soil ${(soil / nLand).toFixed(2)} -> ${(soil2 / nLand).toFixed(2)}`,
  );
}
