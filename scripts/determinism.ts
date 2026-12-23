// Same seed must give bit-identical worlds, weather and creatures; different seeds must differ.
import { createHash } from 'node:crypto';
import { Sim } from '../src/sim/sim';
import { renderHeight } from '../src/sim/world';

function digest(seed: string): string {
  const sim = new Sim(seed, 5000);
  for (let i = 0; i < 3000; i++) sim.step();
  const eco = sim.eco;
  const h = createHash('sha1');
  h.update(new Uint8Array(renderHeight(sim.world.terrain, 128).buffer));
  h.update(new Uint8Array(sim.weather.q.buffer));
  h.update(new Uint8Array(sim.weather.soil.buffer));
  h.update(new Uint8Array(eco.plant.buffer));
  h.update(new Uint8Array(eco.px.buffer, 0, eco.hi * 4));
  h.update(new Uint8Array(eco.energy.buffer, 0, eco.hi * 4));
  h.update(new Uint8Array(eco.genes.buffer, 0, eco.hi * 8 * 4));
  h.update(new Uint8Array(eco.brain.buffer, 0, eco.hi * 146 * 4));
  h.update(String(eco.count) + ':' + eco.nextId);
  return h.digest('hex').slice(0, 16);
}
const a = digest('aurora'), b = digest('aurora'), c = digest('basalt');
console.log(a, b, c, a === b && a !== c ? 'PASS' : 'FAIL');
