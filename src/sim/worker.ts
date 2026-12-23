import { TICK_HZ } from './constants';
import { G_GLOW, G_HUE, G_SPEED, NG, NW } from './genome';
import { toHalf } from './half';
import type { AgentsMsg, FromWorker, HistorySample, ToWorker } from './protocol';
import { Sim } from './sim';
import { sunDirAt } from './time';
import { renderHeight } from './world';

const ctx = self as unknown as {
  postMessage(msg: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};

let sim: Sim | null = null;
let speed = 1;
let acc = 0;
let last = 0;
let lastFields = 0;
let lastAgents = 0;
let lastStats = 0;
let lastFocus = 0;
let ticksWindow = 0;
let workWindow = 0;
let windowStart = 0;
let achieved = 1;
let tickMs = 0;
let focusId = 0;
let samples: HistorySample[] = [];
const counters = { births: 0, deaths: 0, kills: 0, matings: 0, clones: 0, immigrations: 0, capHits: 0 };

// A MessageChannel ping reschedules without the 4 ms timer clamp, so fast speeds use the whole core.
const chan = new MessageChannel();
let generation = 0;
chan.port1.onmessage = (e) => { if (e.data === generation) loop(); };

/** Run a freshly woken world on until most of a species stands in good light: a day at the very most. */
function dawn(sim: Sim, species: number): void {
  const e = sim.eco, sun = [0, 0, 0];
  for (let t = 0; t < 900; t++) {
    if (t % 20 === 0) {
      sunDirAt(sim.time, sun);
      let lit = 0, n = 0;
      for (let i = 0; i < e.hi; i++) if (e.alive[i] && e.species[i] === species) { n++; const d = e.px[i] * sun[0] + e.py[i] * sun[1] + e.pz[i] * sun[2]; if (d > 0.35) lit++; }
      if (!n || lit >= Math.max(1, n * 0.2)) return;
    }
    sim.step();
  }
}

function snapshot(): void {
  const eco = sim!.eco;
  const n = eco.hi;
  const msg: AgentsMsg = {
    type: 'agents', time: sim!.time, n, count: eco.count,
    pos: new Float32Array(n * 3), head: new Float32Array(n * 3), a: new Float32Array(n * 4), b: new Float32Array(n * 4),
    id: new Uint32Array(n), species: new Int32Array(n), flags: new Uint8Array(n),
  };
  for (let i = 0; i < n; i++) {
    if (!eco.alive[i]) continue;
    const o3 = i * 3, o4 = i * 4, g = i * NG;
    msg.pos[o3] = eco.px[i]; msg.pos[o3 + 1] = eco.py[i]; msg.pos[o3 + 2] = eco.pz[i];
    msg.head[o3] = eco.hx[i]; msg.head[o3 + 1] = eco.hy[i]; msg.head[o3 + 2] = eco.hz[i];
    msg.a[o4] = eco.size[i];
    msg.a[o4 + 1] = eco.speed[i] / eco.vmax[i];
    msg.a[o4 + 2] = eco.energy[i] / eco.emax[i];
    msg.a[o4 + 3] = eco.age[i];
    msg.b[o4] = eco.diet[i];
    msg.b[o4 + 1] = eco.genes[g + G_HUE];
    msg.b[o4 + 2] = eco.genes[g + G_GLOW];
    msg.b[o4 + 3] = eco.genes[g + G_SPEED];
    msg.id[i] = eco.id[i];
    msg.species[i] = eco.species[i];
    msg.flags[i] = eco.flags[i];
  }
  ctx.postMessage(msg, [msg.pos.buffer, msg.head.buffer, msg.a.buffer, msg.b.buffer, msg.id.buffer, msg.species.buffer, msg.flags.buffer]);
}

function drainCounters(): void {
  const eco = sim!.eco;
  counters.births += eco.births; counters.deaths += eco.deaths; counters.kills += eco.kills;
  counters.matings += eco.matings; counters.clones += eco.clones;
  counters.immigrations += eco.immigrations; counters.capHits += eco.capHits;
  eco.births = eco.deaths = eco.kills = eco.matings = eco.clones = eco.immigrations = eco.capHits = 0;
}

function sendStats(): void {
  const eco = sim!.eco;
  drainCounters();
  const w = sim!.world;
  let pl = 0;
  for (let c = 0; c < w.grid.count; c++) if (w.land[c]) pl += eco.plant[c] * w.grid.area[c];
  ctx.postMessage({
    type: 'stats', time: sim!.time, count: eco.count, ...counters, plant: pl / w.landArea,
    species: eco.book.list.filter((s) => s.extinct < 0 || sim!.time - s.extinct < 600).map((s) => ({ ...s })),
    speciesEver: eco.book.list.length,
    samples, events: eco.events,
  });
  samples = [];
  eco.events = [];
  counters.births = counters.deaths = counters.kills = counters.matings = counters.clones = 0;
}

function sendFocus(): void {
  const eco = sim!.eco;
  let slot = -1;
  for (let i = 0; i < eco.hi; i++) if (eco.alive[i] && eco.id[i] === focusId) { slot = i; break; }
  eco.focusSlot = slot;
  if (slot < 0) {
    ctx.postMessage({ type: 'focus', id: focusId, alive: false, slot: -1, gen: 0, species: 0, age: 0, energy: 0, emax: 1, genes: [], sense: 0, brain: [], inputs: [], outputs: [], threat: 0, prey: 0, mate: 0, children: 0 });
    focusId = 0;
    return;
  }
  const idOf = (s: number) => (s >= 0 && eco.alive[s] ? eco.id[s] : 0);
  ctx.postMessage({
    type: 'focus', id: focusId, alive: true, slot, gen: eco.gen[slot], species: eco.species[slot], age: eco.age[slot],
    energy: eco.energy[slot], emax: eco.emax[slot],
    genes: Array.from(eco.genes.subarray(slot * NG, slot * NG + NG)), sense: eco.sense[slot],
    brain: Array.from(eco.brain.subarray(slot * NW, slot * NW + NW)),
    inputs: Array.from(eco.focusInputs), outputs: [eco.turn[slot], eco.thrust[slot]],
    threat: idOf(eco.tThreat[slot]), prey: idOf(eco.tPrey[slot]), mate: idOf(eco.tMate[slot]),
    children: eco.lineage.recs.get(focusId)?.kids ?? 0,
  });
}

function loop(): void {
  if (!sim) return;
  const now = performance.now();
  const elapsed = Math.min(0.25, (now - last) / 1000);
  last = now;
  acc += elapsed * speed * TICK_HZ;
  // Never bank more than a quarter second of work; the speed readout drops instead.
  const cap = Math.max(2, speed * TICK_HZ * 0.25);
  if (acc > cap) acc = cap;
  let ran = 0;
  while (acc >= 1 && performance.now() - now < 12) {
    sim.step();
    acc -= 1;
    ran++;
    if (sim.tick % 50 === 0) {
      const counts: number[] = [];
      for (const s of sim.eco.book.list) if (s.extinct < 0 && s.count > 0) counts.push(s.id, s.count);
      samples.push({ time: sim.time, counts });
      if (samples.length > 400) samples.shift();
    }
  }
  const after = performance.now();
  ticksWindow += ran;
  workWindow += after - now;
  if (now - windowStart >= 500) {
    achieved = ticksWindow / TICK_HZ / ((now - windowStart) / 1000);
    if (ticksWindow > 0) tickMs = workWindow / ticksWindow;
    ticksWindow = 0;
    workWindow = 0;
    windowStart = now;
  }
  if (ran > 0 || speed === 0) {
    ctx.postMessage({ type: 'state', tick: sim.tick, time: sim.time, speed: speed === 0 ? 0 : achieved, tickMs });
  }
  if (ran > 0 && after - lastAgents >= 33) { lastAgents = after; snapshot(); }
  if (after - lastFields >= 250) {
    lastFields = after;
    const dyn = new Uint8Array(sim.world.grid.count * 4);
    sim.packDyn(dyn);
    ctx.postMessage({ type: 'fields', time: sim.time, dyn }, [dyn.buffer]);
  }
  if (after - lastStats >= 200) { lastStats = after; sendStats(); }
  if (focusId && after - lastFocus >= 100) { lastFocus = after; sendFocus(); }
  // Yield so incoming messages are handled, then continue at once when there is work banked.
  if (speed > 1 && acc >= 1) chan.port2.postMessage(generation);
  else {
    const gen = generation;
    setTimeout(() => { if (gen === generation) loop(); }, speed > 1 ? 1 : 8);
  }
}

ctx.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'init' || msg.type === 'load') {
    generation++;
    const t0 = performance.now();
    let guests = 0;
    if (msg.type === 'load') {
      sim = Sim.load(msg.world);
      if (msg.guests) {
        const s = Sim.stock(msg.guests.world, msg.guests.species, msg.guests.count);
        guests = sim.eco.book.create(0, sim.time).id;
        sim.eco.release(s.genes, s.brains, msg.guests.count, guests);
      }
      dawn(sim, guests || msg.visit);
    } else sim = new Sim(msg.seed, msg.maxAgents);
    const hf = renderHeight(sim.world.terrain, msg.heightRes);
    const height = new Uint16Array(hf.length);
    for (let i = 0; i < hf.length; i++) height[i] = toHalf(hf[i]);
    const elev = new Float32Array(hf.length / 4);
    for (let i = 0; i < elev.length; i++) elev[i] = hf[i * 4 + 3];
    const climate = new Uint8Array(sim.world.grid.count * 4);
    sim.packClimate(climate);
    ctx.postMessage(
      { type: 'world', seed: sim.seedText, guests, heightRes: msg.heightRes, height, elev, climate, genMs: performance.now() - t0 },
      [height.buffer, elev.buffer, climate.buffer],
    );
    last = windowStart = performance.now();
    lastFields = lastAgents = lastStats = 0;
    acc = 0;
    samples = [];
    focusId = 0;
    snapshot();
    const gen = generation;
    setTimeout(() => { if (gen === generation) loop(); }, 0);
  } else if (msg.type === 'speed') {
    speed = msg.speed;
    acc = 0;
  } else if (msg.type === 'focus') {
    focusId = msg.id;
    lastFocus = 0;
    if (sim && !focusId) sim.eco.focusSlot = -1;
    if (sim && focusId) sendFocus();
  } else if (msg.type === 'lineage') {
    if (!sim) return;
    const lin = sim.eco.lineage;
    ctx.postMessage({
      type: 'lineage', id: msg.id, chain: lin.chain(msg.id).map((r) => ({ ...r })),
      expand: msg.expand ?? 0, children: msg.expand ? lin.children(msg.expand).map((r) => ({ ...r })) : [],
    });
  }
};
