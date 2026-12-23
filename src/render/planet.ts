import * as THREE from 'three';
import { CLOUD_ALT, R, SIM_N } from '../sim/constants';
import { faceVec } from '../sim/cubegrid';
import type { WorldMsg } from '../sim/protocol';
import { CLOUD_FRAG, OCEAN_FRAG, SHELL_VERT, TERRAIN_FRAG, TERRAIN_VERT } from './shaders';
import type { Tier } from './tier';

/** Unit cube-sphere, `seg` quads per face edge, wound counter-clockwise seen from outside. */
export function cubeSphere(seg: number): THREE.BufferGeometry {
  const n = seg + 1;
  const pos = new Float32Array(6 * n * n * 3);
  const grid = new Float32Array(6 * n * n * 3);
  const idx = new Uint32Array(6 * seg * seg * 6);
  const v = [0, 0, 0];
  let ii = 0;
  for (let f = 0; f < 6; f++) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        // tan warp evens out vertex spacing; (2i - seg)/seg is exactly antisymmetric so face edges match bit for bit.
        const a = Math.tan(((2 * i - seg) / seg) * (Math.PI / 4));
        const b = Math.tan(((2 * j - seg) / seg) * (Math.PI / 4));
        faceVec(f, a, b, v, 0);
        const inv = 1 / Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
        const o = (f * n * n + j * n + i) * 3;
        pos[o] = v[0] * inv;
        pos[o + 1] = v[1] * inv;
        pos[o + 2] = v[2] * inv;
        grid[o] = i;
        grid[o + 1] = j;
        grid[o + 2] = f;
      }
    }
    // Check winding once per face.
    const p = (k: number) => new THREE.Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
    const base = f * n * n;
    const c = Math.floor(seg / 2) * n + Math.floor(seg / 2) + base;
    const nrm = p(c + 1).sub(p(c)).cross(p(c + n).sub(p(c)));
    const flip = nrm.dot(p(c)) < 0;
    for (let j = 0; j < seg; j++) {
      for (let i = 0; i < seg; i++) {
        const a = base + j * n + i, b = a + 1, d = a + n, e = d + 1;
        if (flip) { idx[ii++] = a; idx[ii++] = d; idx[ii++] = b; idx[ii++] = b; idx[ii++] = d; idx[ii++] = e; }
        else { idx[ii++] = a; idx[ii++] = b; idx[ii++] = d; idx[ii++] = b; idx[ii++] = e; idx[ii++] = d; }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aGrid', new THREE.BufferAttribute(grid, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), R + 12);
  return g;
}

type CubeData = Uint8Array | Uint16Array;

function cubeTexture(N: number, data: CubeData, type: THREE.TextureDataType): THREE.CubeTexture {
  const per = N * N * 4;
  const faces: THREE.DataTexture[] = [];
  for (let f = 0; f < 6; f++) faces.push(new THREE.DataTexture(data.subarray(f * per, (f + 1) * per), N, N, THREE.RGBAFormat, type));
  const tex = new THREE.CubeTexture(faces as unknown as HTMLImageElement[]);
  tex.format = THREE.RGBAFormat;
  tex.type = type;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function setCubeData(tex: THREE.CubeTexture, N: number, data: CubeData): void {
  const per = N * N * 4;
  const faces = tex.image as unknown as THREE.DataTexture[];
  for (let f = 0; f < 6; f++) (faces[f].image as { data: CubeData }).data = data.subarray(f * per, (f + 1) * per);
  tex.needsUpdate = true;
}

export class Planet {
  readonly group = new THREE.Group();
  readonly uniforms: Record<string, THREE.IUniform>;
  readonly clouds: THREE.Mesh;
  private dynA: THREE.CubeTexture;
  private dynB: THREE.CubeTexture;
  private dynDataA: Uint8Array;
  private dynDataB: Uint8Array;
  private haveDyn = false;
  private lastDynAt = 0;
  private dynInterval = 0.25;
  /** Hi-res elevation for CPU lookups (camera collision, picking). */
  elev: Float32Array | null = null;
  /** Climate bytes per sim cell (temperature, moisture, fertility, land). */
  climate: Uint8Array | null = null;
  heightRes = 0;

  constructor(tier: Tier) {
    const n = SIM_N * SIM_N * 6 * 4;
    this.dynDataA = new Uint8Array(n);
    this.dynDataB = new Uint8Array(n);
    this.dynA = cubeTexture(SIM_N, this.dynDataA, THREE.UnsignedByteType);
    this.dynB = cubeTexture(SIM_N, this.dynDataB, THREE.UnsignedByteType);
    const blank = cubeTexture(1, new Uint8Array(24), THREE.UnsignedByteType);
    this.uniforms = {
      uHeight: { value: blank },
      uClimate: { value: blank },
      uDynA: { value: this.dynA },
      uDynB: { value: this.dynB },
      uDynMix: { value: 1 },
      uSeason: { value: 0 },
      uTime: { value: 0 },
      uPixelAngle: { value: 0.001 },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    };

    const geo = cubeSphere(tier.meshSeg);
    const terrain = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { ...this.uniforms, uSeg: { value: tier.meshSeg } },
        vertexShader: TERRAIN_VERT,
        fragmentShader: TERRAIN_FRAG,
      }),
    );
    const shellGeo = cubeSphere(tier.name === 'low' ? 48 : 80);
    const ocean = new THREE.Mesh(
      shellGeo,
      new THREE.ShaderMaterial({
        uniforms: { ...this.uniforms, uRadius: { value: R }, uSink: { value: 1 } },
        vertexShader: SHELL_VERT,
        fragmentShader: OCEAN_FRAG,
      }),
    );
    this.clouds = new THREE.Mesh(
      shellGeo,
      new THREE.ShaderMaterial({
        uniforms: { ...this.uniforms, uRadius: { value: R + CLOUD_ALT }, uSink: { value: 0 }, uCloudFade: { value: 1 } },
        vertexShader: SHELL_VERT,
        fragmentShader: CLOUD_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.clouds.renderOrder = 10;
    for (const m of [terrain, ocean, this.clouds]) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
    this.group.visible = false;
  }

  setWorld(msg: WorldMsg): void {
    const old = this.uniforms.uHeight.value as THREE.CubeTexture;
    const oldC = this.uniforms.uClimate.value as THREE.CubeTexture;
    this.uniforms.uHeight.value = cubeTexture(msg.heightRes, msg.height, THREE.HalfFloatType);
    this.uniforms.uClimate.value = cubeTexture(SIM_N, msg.climate, THREE.UnsignedByteType);
    if (old !== oldC) oldC.dispose();
    old.dispose();
    this.elev = msg.elev;
    this.climate = msg.climate;
    this.heightRes = msg.heightRes;
    this.haveDyn = false;
    this.group.visible = true;
  }

  setFields(dyn: Uint8Array, now: number): void {
    if (!this.haveDyn) {
      this.dynDataA.set(dyn);
      this.dynDataB.set(dyn);
      setCubeData(this.dynA, SIM_N, this.dynDataA);
      setCubeData(this.dynB, SIM_N, this.dynDataB);
      this.haveDyn = true;
      this.uniforms.uDynMix.value = 1;
    } else {
      // Freeze the currently displayed blend into A, then fade towards the new field in B.
      const m = this.uniforms.uDynMix.value as number;
      const a = this.dynDataA, b = this.dynDataB;
      if (m >= 1) a.set(b);
      else if (m > 0) for (let i = 0; i < a.length; i++) a[i] = a[i] + (b[i] - a[i]) * m;
      b.set(dyn);
      setCubeData(this.dynA, SIM_N, a);
      setCubeData(this.dynB, SIM_N, b);
      this.uniforms.uDynMix.value = 0;
      this.dynInterval = Math.min(1, Math.max(0.1, (now - this.lastDynAt) / 1000));
    }
    this.lastDynAt = now;
  }

  update(dt: number): void {
    const u = this.uniforms.uDynMix;
    u.value = Math.min(1, (u.value as number) + dt / this.dynInterval);
  }
}
