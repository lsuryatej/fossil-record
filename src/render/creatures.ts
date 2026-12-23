import * as THREE from 'three';
import type { AgentsMsg } from '../sim/protocol';
import { geneColor, glowColor, speciesColor, speciesHue } from './color';
import { CREATURE_FRAG, CREATURE_VERT, DOT_FRAG, DOT_VERT, SHADOW_FRAG, SHADOW_VERT } from './shaders';

const CY = 0.25;

/** Low-poly tadpole-like body, about 370 triangles: body, two eyes, two ears. Length 1 along +z. */
function creatureGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const part: number[] = [];
  const idx: number[] = [];
  const RINGS = 12, SEG = 14;
  const radius = (t: number) => 0.3 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.7) * (0.55 + 0.45 * Math.min(1, t / 0.7));
  for (let k = 0; k <= RINGS; k++) {
    const t = k / RINGS;
    const r = k === 0 || k === RINGS ? 0 : radius(t);
    for (let s = 0; s < SEG; s++) {
      const a = (s / SEG) * Math.PI * 2;
      pos.push(Math.cos(a) * r, CY + Math.sin(a) * r * 0.85, t - 0.5);
      part.push(0);
    }
  }
  for (let k = 0; k < RINGS; k++) {
    for (let s = 0; s < SEG; s++) {
      const a = k * SEG + s, b = k * SEG + ((s + 1) % SEG), c = a + SEG, d = b + SEG;
      idx.push(a, b, c, b, d, c);
    }
  }
  const blob = (cx: number, cy: number, cz: number, r: number, p: number) => {
    const base = pos.length / 3;
    const N = 6;
    for (let i = 0; i < N; i++) {
      const an = (i / N) * Math.PI * 2;
      pos.push(cx + Math.cos(an) * r, cy + Math.sin(an) * r * 1.05, cz + r * 0.25);
      part.push(p);
    }
    pos.push(cx, cy, cz + r * 1.05, cx, cy, cz - r * 0.8);
    part.push(p, p);
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      idx.push(base + i, base + j, base + N, base + j, base + i, base + N + 1);
    }
  };
  blob(0.12, CY + 0.13, 0.26, 0.056, 1);
  blob(-0.12, CY + 0.13, 0.26, 0.056, 1);
  const ear = (sx: number) => {
    const base = pos.length / 3;
    pos.push(sx * 0.07, CY + 0.17, 0.2, sx * 0.17, CY + 0.17, 0.14, sx * 0.1, CY + 0.17, 0.06, sx * 0.16, CY + 0.38, 0.1);
    part.push(2, 2, 2, 2);
    const f = sx > 0 ? [[0, 1, 3], [1, 2, 3], [2, 0, 3], [0, 2, 1]] : [[1, 0, 3], [2, 1, 3], [0, 2, 3], [2, 0, 1]];
    for (const t of f) idx.push(base + t[0], base + t[1], base + t[2]);
  };
  ear(1);
  ear(-1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export type ColorMode = 'species' | 'gene';

/** All creatures in one instanced draw call. Positions are interpolated on the GPU between snapshots. */
export class Creatures {
  readonly mesh: THREE.Mesh;
  /** Cheap billboard for creatures that are only a few pixels across. */
  readonly dots: THREE.Mesh;
  /** Soft contact shadow under each creature that is drawn as a body. */
  readonly shadows: THREE.Mesh;
  private shadowGeo: THREE.InstancedBufferGeometry;
  private dotGeo: THREE.InstancedBufferGeometry;
  readonly cap: number;
  n = 0;
  count = 0;
  readonly ids: Uint32Array;
  readonly species: Int32Array;
  readonly flags: Uint8Array;
  readonly p0: Float32Array;
  readonly p1: Float32Array;
  readonly h0: Float32Array;
  readonly h1: Float32Array;
  readonly a: Float32Array;
  readonly b: Float32Array;
  private col: Float32Array;
  private glow: Float32Array;
  private attrs: THREE.InstancedBufferAttribute[] = [];
  private geo: THREE.InstancedBufferGeometry;
  private snapAt = 0;
  private interval = 0.1;
  lerp = 1;
  colorMode: ColorMode = 'species';
  readonly uniforms: Record<string, THREE.IUniform>;
  private byId = new Map<number, number>();

  constructor(cap: number, shared: Record<string, THREE.IUniform>) {
    this.cap = cap;
    this.ids = new Uint32Array(cap);
    this.species = new Int32Array(cap);
    this.flags = new Uint8Array(cap);
    this.p0 = new Float32Array(cap * 3);
    this.p1 = new Float32Array(cap * 3);
    this.h0 = new Float32Array(cap * 3);
    this.h1 = new Float32Array(cap * 3);
    this.a = new Float32Array(cap * 4);
    this.b = new Float32Array(cap * 4);
    this.col = new Float32Array(cap * 3);
    this.glow = new Float32Array(cap * 3);
    const base = creatureGeometry();
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('normal', base.getAttribute('normal'));
    geo.setAttribute('aPart', base.getAttribute('aPart'));
    const add = (name: string, arr: Float32Array, size: number) => {
      const at = new THREE.InstancedBufferAttribute(arr, size);
      at.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, at);
      this.attrs.push(at);
    };
    add('aP0', this.p0, 3); add('aP1', this.p1, 3); add('aH0', this.h0, 3); add('aH1', this.h1, 3);
    add('aA', this.a, 4); add('aB', this.b, 4); add('aCol', this.col, 3); add('aGlow', this.glow, 3);
    geo.instanceCount = 0;
    this.geo = geo;
    this.uniforms = {
      uHeight: shared.uHeight,
      uSunDir: shared.uSunDir,
      uTime: shared.uTime,
      uPixelAngle: shared.uPixelAngle,
      uLerp: { value: 1 },
      uMinPx: { value: 3.2 },
    };
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: CREATURE_VERT, fragmentShader: CREATURE_FRAG }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;

    const dg = new THREE.InstancedBufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    dg.setIndex([0, 1, 2, 0, 2, 3]);
    for (const name of ['aP0', 'aP1', 'aA', 'aB', 'aCol', 'aGlow']) dg.setAttribute(name, geo.getAttribute(name));
    dg.instanceCount = 0;
    this.dotGeo = dg;
    this.dots = new THREE.Mesh(dg, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: DOT_VERT, fragmentShader: DOT_FRAG }));
    this.dots.frustumCulled = false;
    this.dots.matrixAutoUpdate = false;

    const sg = new THREE.InstancedBufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    sg.setIndex([0, 1, 2, 0, 2, 3]);
    for (const name of ['aP0', 'aP1', 'aH0', 'aH1', 'aA']) sg.setAttribute(name, geo.getAttribute(name));
    sg.instanceCount = 0;
    this.shadowGeo = sg;
    this.shadows = new THREE.Mesh(
      sg,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms, vertexShader: SHADOW_VERT, fragmentShader: SHADOW_FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      }),
    );
    this.shadows.frustumCulled = false;
    this.shadows.matrixAutoUpdate = false;
    this.shadows.renderOrder = 2;
  }

  reset(): void {
    this.n = 0;
    this.count = 0;
    this.ids.fill(0);
    this.a.fill(0);
    this.byId.clear();
    this.geo.instanceCount = 0;
    this.dotGeo.instanceCount = 0;
    this.shadowGeo.instanceCount = 0;
    for (const at of this.attrs) at.needsUpdate = true;
  }

  private paint(i: number, hueGene: number, glowGene: number): void {
    const sp = this.species[i];
    if (this.colorMode === 'species') speciesColor(speciesHue(sp), sp, hueGene, this.col, i * 3);
    else geneColor(hueGene, this.col, i * 3);
    glowColor(glowGene, this.glow, i * 3);
  }

  setColorMode(mode: ColorMode): void {
    this.colorMode = mode;
    for (let i = 0; i < this.n; i++) if (this.ids[i]) this.paint(i, this.hueGene[i] ?? 0.5, this.glowGene[i] ?? 0.5);
    this.attrs[6].needsUpdate = true;
  }

  private hueGene = new Float32Array(0);
  private glowGene = new Float32Array(0);

  setSnapshot(msg: AgentsMsg, now: number): void {
    const n = Math.min(msg.n, this.cap);
    const t = this.lerp;
    const { p0, p1, h0, h1, a, b, ids } = this;
    if (this.hueGene.length < this.cap) { this.hueGene = new Float32Array(this.cap); this.glowGene = new Float32Array(this.cap); }
    this.byId.clear();
    for (let i = 0; i < n; i++) {
      const id = msg.id[i];
      const o3 = i * 3, o4 = i * 4;
      if (id === 0) { ids[i] = 0; a[o4] = 0; continue; }
      if (ids[i] === id && i < this.n) {
        // Continue from where the creature is currently drawn.
        let x = p0[o3] + (p1[o3] - p0[o3]) * t, y = p0[o3 + 1] + (p1[o3 + 1] - p0[o3 + 1]) * t, z = p0[o3 + 2] + (p1[o3 + 2] - p0[o3 + 2]) * t;
        const l = 1 / Math.sqrt(x * x + y * y + z * z);
        p0[o3] = x * l; p0[o3 + 1] = y * l; p0[o3 + 2] = z * l;
        h0[o3] += (h1[o3] - h0[o3]) * t; h0[o3 + 1] += (h1[o3 + 1] - h0[o3 + 1]) * t; h0[o3 + 2] += (h1[o3 + 2] - h0[o3 + 2]) * t;
      } else {
        p0[o3] = msg.pos[o3]; p0[o3 + 1] = msg.pos[o3 + 1]; p0[o3 + 2] = msg.pos[o3 + 2];
        h0[o3] = msg.head[o3]; h0[o3 + 1] = msg.head[o3 + 1]; h0[o3 + 2] = msg.head[o3 + 2];
      }
      p1[o3] = msg.pos[o3]; p1[o3 + 1] = msg.pos[o3 + 1]; p1[o3 + 2] = msg.pos[o3 + 2];
      h1[o3] = msg.head[o3]; h1[o3 + 1] = msg.head[o3 + 1]; h1[o3 + 2] = msg.head[o3 + 2];
      a[o4] = msg.a[o4]; a[o4 + 1] = msg.a[o4 + 1]; a[o4 + 2] = msg.a[o4 + 2]; a[o4 + 3] = msg.a[o4 + 3];
      b[o4] = msg.b[o4];
      b[o4 + 1] = msg.flags[i];
      b[o4 + 2] = ((id * 2654435761) >>> 0) / 4294967296;
      b[o4 + 3] = msg.b[o4 + 3];
      const changed = ids[i] !== id || this.species[i] !== msg.species[i];
      ids[i] = id;
      this.species[i] = msg.species[i];
      this.flags[i] = msg.flags[i];
      this.hueGene[i] = msg.b[o4 + 1];
      this.glowGene[i] = msg.b[o4 + 2];
      if (changed) this.paint(i, msg.b[o4 + 1], msg.b[o4 + 2]);
      this.byId.set(id, i);
    }
    for (let i = n; i < this.n; i++) { ids[i] = 0; a[i * 4] = 0; }
    this.n = Math.max(n, this.n);
    this.count = msg.count;
    this.geo.instanceCount = this.n;
    this.dotGeo.instanceCount = this.n;
    this.shadowGeo.instanceCount = this.n;
    for (const at of this.attrs) at.needsUpdate = true;
    if (this.snapAt) this.interval += (Math.min(0.5, (now - this.snapAt) / 1000) - this.interval) * 0.3;
    this.snapAt = now;
    this.lerp = 0;
    this.uniforms.uLerp.value = 0;
  }

  update(now: number): void {
    if (!this.snapAt) return;
    this.lerp = Math.min(1, (now - this.snapAt) / 1000 / Math.max(0.02, this.interval));
    this.uniforms.uLerp.value = this.lerp;
  }

  /** Linear RGB display colour of a slot. */
  colorOf(slot: number): Float32Array {
    return this.col.subarray(slot * 3, slot * 3 + 3);
  }

  /** Bioluminescence colour of a slot. */
  glowOf(slot: number): Float32Array {
    return this.glow.subarray(slot * 3, slot * 3 + 3);
  }

  slotOf(id: number): number {
    const s = this.byId.get(id);
    return s !== undefined && this.ids[s] === id ? s : -1;
  }

  /** Current drawn direction of a slot (unit vector). */
  dirOf(slot: number, out: THREE.Vector3): THREE.Vector3 {
    const o = slot * 3, t = this.lerp;
    return out
      .set(this.p0[o] + (this.p1[o] - this.p0[o]) * t, this.p0[o + 1] + (this.p1[o + 1] - this.p0[o + 1]) * t, this.p0[o + 2] + (this.p1[o + 2] - this.p0[o + 2]) * t)
      .normalize();
  }

  headingOf(slot: number, out: THREE.Vector3): THREE.Vector3 {
    const o = slot * 3, t = this.lerp;
    return out
      .set(this.h0[o] + (this.h1[o] - this.h0[o]) * t, this.h0[o + 1] + (this.h1[o + 1] - this.h0[o + 1]) * t, this.h0[o + 2] + (this.h1[o + 2] - this.h0[o + 2]) * t)
      .normalize();
  }
}
