import * as THREE from 'three';
import { dirToCell } from '../sim/cubegrid';
import type { AgentsMsg, FieldsMsg, FocusMsg, StateMsg, WorldMsg } from '../sim/protocol';
import { seasonAt, sunDirAt } from '../sim/time';
import { Bloom } from './bloom';
import { CameraRig } from './cameraRig';
import { Creatures } from './creatures';
import { FocusViz } from './focus';
import { Planet } from './planet';
import { POST_FRAG, POST_VERT } from './shaders';
import { detectTier, type Tier } from './tier';

export interface FrameStats {
  fps: number;
  p50: number;
  p95: number;
  max: number;
  scale: number;
  /** GPU time per frame in ms, or -1 when the timer extension is missing. */
  gpuMs: number;
  tier: string;
  width: number;
  height: number;
}

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly tier: Tier;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly planet: Planet;
  readonly creatures: Creatures;
  readonly focusViz: FocusViz;
  /** Id of the creature the camera follows, 0 for none. */
  followId = 0;
  /** Latest detail record for the followed creature. */
  focus: FocusMsg | null = null;
  /** True while the followed creature is alive and on screen data. */
  followAlive = false;
  private fDir = new THREE.Vector3();
  private fHead = new THREE.Vector3();
  private fWorld = new THREE.Vector3();
  private tA = new THREE.Vector3();
  private tB = new THREE.Vector3();
  private tC = new THREE.Vector3();
  private viewProj = new THREE.Matrix4();
  private bloom: Bloom;
  private rt!: THREE.WebGLRenderTarget;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private post: THREE.ShaderMaterial;
  private hdr: boolean;
  private scale = 1;
  private frameTimes = new Float32Array(240);
  private frameIdx = 0;
  private frameCount = 0;
  private slowWindows = 0;
  private fastWindows = 0;
  private win: number[] = [];
  private winStart = 0;
  private startedAt = performance.now();
  private gl: WebGL2RenderingContext;
  private timerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private queries: WebGLQuery[] = [];
  private gpuMs = -1;
  private gpuWin: number[] = [];
  private last = 0;
  private visualTime = 0;
  private exposure = 1;
  private sun = [1, 0, 0];
  // Sim clock, extrapolated between worker messages.
  simTime = 0;
  simSpeed = 1;
  private clockAt = 0;
  private clockTime = 0;
  private haveClock = false;
  dragging = false;
  onFrame: ((dt: number) => void) | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.gl = gl;
    this.timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.tier = detectTier(gl);
    this.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.autoClear = true;

    this.rig = new CameraRig(1);
    this.planet = new Planet(this.tier);
    this.scene.add(this.planet.group);
    this.creatures = new Creatures(Math.max(this.tier.maxAgents, 5000), this.planet.uniforms);
    this.scene.add(this.creatures.shadows);
    this.scene.add(this.creatures.mesh);
    this.scene.add(this.creatures.dots);
    this.focusViz = new FocusViz(this.planet.uniforms.uHeight);
    this.scene.add(this.focusViz.group);
    this.bloom = new Bloom(this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType);
    this.rig.heightAt = (x, y, z) => {
      const e = this.planet.elev;
      return e ? e[dirToCell(x, y, z, this.planet.heightRes)] : 0;
    };

    this.post = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        tBloom: { value: null },
        uBloom: { value: 0.55 },
        uProjInv: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() },
        uSunDir: this.planet.uniforms.uSunDir,
        uExposure: { value: 1 },
        uTime: { value: 0 },
        uRes: { value: new THREE.Vector2(1, 1) },
      },
      defines: { ATM_STEPS: this.tier.atmSteps },
      vertexShader: POST_VERT,
      fragmentShader: POST_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    const quad = new THREE.Mesh(tri, this.post);
    quad.frustumCulled = false;
    this.postScene.add(quad);

    this.resize();
    addEventListener('resize', () => this.resize());
  }

  private dpr(): number {
    return Math.min(devicePixelRatio || 1, this.tier.dprCap);
  }

  resize(): void {
    const w = Math.max(1, Math.floor(innerWidth * this.dpr()));
    const h = Math.max(1, Math.floor(innerHeight * this.dpr()));
    this.renderer.setSize(w, h, false);
    this.rig.camera.aspect = w / h;
    this.shift();
    this.allocTarget();
  }

  /** Pixels to move the subject right and up, so a panel can cover the rest of the picture. */
  offset = { x: 0, y: 0 };
  shift(): void {
    const c = this.rig.camera, w = innerWidth, h = innerHeight;
    if (this.offset.x || this.offset.y) c.setViewOffset(w, h, -this.offset.x, this.offset.y, w, h);
    else c.clearViewOffset();
    c.updateProjectionMatrix();
  }

  private allocTarget(): void {
    const fw = innerWidth * this.dpr(), fh = innerHeight * this.dpr();
    const k = this.scale * Math.min(1, Math.sqrt(this.tier.pixelBudget / Math.max(1, fw * fh)));
    const w = Math.max(1, Math.floor(fw * k));
    const h = Math.max(1, Math.floor(fh * k));
    this.rt?.dispose();
    this.rt?.depthTexture?.dispose();
    this.rt = new THREE.WebGLRenderTarget(w, h, {
      type: this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      samples: this.tier.msaa,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: new THREE.DepthTexture(w, h),
    });
    this.rt.texture.colorSpace = THREE.NoColorSpace;
    this.post.uniforms.tColor.value = this.rt.texture;
    this.post.uniforms.tDepth.value = this.rt.depthTexture;
    this.bloom.resize(w, h);
    this.post.uniforms.tBloom.value = this.bloom.texture;
    (this.post.uniforms.uRes.value as THREE.Vector2).set(w, h);
    this.planet.uniforms.uPixelAngle.value = (2 * Math.tan((this.rig.camera.fov * Math.PI) / 360)) / h;
  }

  setWorld(msg: WorldMsg): void {
    this.planet.setWorld(msg);
    this.creatures.reset();
    this.haveClock = false;
  }

  /** World position of a creature slot, lifted above the ground by `lift` units. */
  worldOf(slot: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
    this.creatures.dirOf(slot, out);
    const e = this.planet.elev ? this.planet.elev[dirToCell(out.x, out.y, out.z, this.planet.heightRes)] : 0;
    return out.multiplyScalar(100 + Math.max(0, e) + lift);
  }

  /** Project a world position to CSS pixels. Returns false when it is behind the camera. */
  project(world: THREE.Vector3, out: { x: number; y: number }): boolean {
    const v = this.tC.copy(world).applyMatrix4(this.viewProj);
    out.x = (v.x * 0.5 + 0.5) * innerWidth;
    out.y = (-v.y * 0.5 + 0.5) * innerHeight;
    return v.z > -1 && v.z < 1;
  }

  /** Id of the creature nearest to a screen point, or 0. */
  pick(x: number, y: number): number {
    const c = this.creatures;
    const cam = this.rig.camera;
    const camLen = cam.position.length();
    const horizon = 100 / camLen - 0.02;
    const pixelAngle = (2 * Math.tan((cam.fov * Math.PI) / 360)) / innerHeight;
    const p = { x: 0, y: 0 };
    let best = 0, bestD = Infinity;
    for (let i = 0; i < c.n; i++) {
      if (!c.ids[i]) continue;
      const w = this.worldOf(i, 0.3, this.tA);
      if (w.dot(cam.position) / (w.length() * camLen) < horizon) continue;
      if (!this.project(w, p)) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      const radius = Math.max(14, (c.a[i * 4] * 0.6) / (w.distanceTo(cam.position) * pixelAngle));
      if (d < radius && d < bestD) { bestD = d; best = c.ids[i]; }
    }
    return best;
  }

  follow(id: number): void {
    this.followId = id;
    this.focus = null;
    this.rig.moveRate = 5;
    this.rig.zoomRate = 1.5;
    if (this.rig.altT > 12) this.rig.altT = 7.5;
  }

  release(): void {
    this.followId = 0;
    this.focus = null;
    this.rig.followDir = null;
    this.rig.moveRate = 12;
    this.rig.zoomRate = 6;
  }

  setAgents(msg: AgentsMsg): void {
    this.creatures.setSnapshot(msg, performance.now());
  }

  setFields(msg: FieldsMsg): void {
    this.planet.setFields(msg.dyn, performance.now());
  }

  setClock(msg: StateMsg): void {
    this.clockAt = performance.now();
    this.clockTime = msg.time;
    this.simSpeed = msg.speed;
    if (!this.haveClock) {
      this.simTime = msg.time;
      this.haveClock = true;
    }
  }

  stats(): FrameStats {
    const n = Math.min(this.frameCount, this.frameTimes.length);
    const s = Array.from(this.frameTimes.subarray(0, n)).sort((a, b) => a - b);
    const avg = s.reduce((a, b) => a + b, 0) / Math.max(1, n);
    return {
      fps: n ? 1000 / avg : 0,
      p50: s[Math.floor(n * 0.5)] ?? 0,
      p95: s[Math.floor(n * 0.95)] ?? 0,
      max: s[n - 1] ?? 0,
      scale: this.scale,
      gpuMs: this.gpuMs,
      tier: this.tier.name,
      width: this.rt.width,
      height: this.rt.height,
    };
  }

  resetStats(): void {
    this.frameCount = 0;
    this.frameIdx = 0;
  }

  /** Collect finished GPU timer queries. */
  private pollGpu(): void {
    const gl = this.gl, ext = this.timerExt;
    if (!ext) return;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    while (this.queries.length) {
      const q = this.queries[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      if (!disjoint) {
        const ms = (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6;
        this.gpuMs = this.gpuMs < 0 ? ms : this.gpuMs + (ms - this.gpuMs) * 0.1;
        this.gpuWin.push(ms);
      }
      gl.deleteQuery(q);
      this.queries.shift();
    }
  }

  /**
   * Lower the internal resolution when the GPU cannot hold 60 fps, and raise it again when there is headroom.
   * Uses GPU timer queries when the browser exposes them. Otherwise falls back to the median frame interval,
   * which a throttled background page would also inflate, so that path needs several bad seconds in a row.
   */
  private adapt(ms: number, now: number): void {
    this.win.push(ms);
    if (now - this.winStart < 1000) return;
    const sorted = this.win.sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    const worst = sorted[sorted.length - 1];
    const gpu = this.gpuWin.length ? this.gpuWin.reduce((a, b) => a + b, 0) / this.gpuWin.length : -1;
    this.win = [];
    this.gpuWin = [];
    this.winStart = now;
    if (document.hidden || now - this.startedAt < 4000) return;
    let slow: boolean, fast: boolean;
    // A throttled or hidden page shows long frame intervals that the GPU did not cause; ignore those.
    if (median > 70) return;
    if (gpu >= 0) {
      slow = gpu > 13.5 && gpu > median * 0.6;
      fast = gpu < 8.5;
    } else {
      slow = median > 19.5 && worst < 120;
      fast = median < 17.2;
    }
    this.slowWindows = slow ? this.slowWindows + 1 : 0;
    this.fastWindows = fast ? this.fastWindows + 1 : 0;
    if (this.slowWindows >= (gpu >= 0 ? 2 : 4) && this.scale > 0.55) {
      this.scale = Math.max(0.55, this.scale - 0.1);
      this.slowWindows = 0;
      this.allocTarget();
    } else if (this.fastWindows >= 5 && this.scale < 1) {
      this.scale = Math.min(1, this.scale + 0.05);
      this.fastWindows = 0;
      this.allocTarget();
    }
  }

  frame(now: number): void {
    const ms = this.last ? now - this.last : 16.7;
    this.last = now;
    const dt = Math.min(0.1, ms / 1000);
    this.frameTimes[this.frameIdx] = ms;
    this.frameIdx = (this.frameIdx + 1) % this.frameTimes.length;
    this.frameCount++;
    this.pollGpu();
    this.adapt(ms, now);

    // Sim clock: advance at the reported speed and ease towards the worker's own time.
    if (this.haveClock) {
      const est = this.clockTime + ((now - this.clockAt) / 1000) * this.simSpeed;
      this.simTime += dt * this.simSpeed;
      this.simTime += (est - this.simTime) * Math.min(1, dt * 4);
    }
    this.visualTime += dt * Math.min(this.simSpeed, 4);

    // Follow target.
    const slot = this.followId ? this.creatures.slotOf(this.followId) : -1;
    this.followAlive = slot >= 0;
    if (slot >= 0) {
      this.creatures.dirOf(slot, this.fDir);
      this.rig.followDir = this.fDir;
    } else this.rig.followDir = null;

    this.onFrame?.(dt);
    this.rig.update(dt, this.dragging);
    this.viewProj.multiplyMatrices(this.rig.camera.projectionMatrix, this.rig.camera.matrixWorldInverse);

    // Sensing overlay for the followed creature.
    const f = this.focus;
    const show = slot >= 0 && !!f && f.id === this.followId && f.alive;
    if (show && f) {
      this.creatures.headingOf(slot, this.fHead);
      this.fHead.addScaledVector(this.fDir, -this.fHead.dot(this.fDir)).normalize();
      this.worldOf(slot, 0.45 * this.creatures.a[slot * 4], this.fWorld);
      const at = (id: number, out: THREE.Vector3) => {
        const s = id ? this.creatures.slotOf(id) : -1;
        return s >= 0 ? this.worldOf(s, 0.45 * this.creatures.a[s * 4], out) : null;
      };
      this.focusViz.update(dt, true, this.fDir, this.fHead, f.sense, this.creatures.colorOf(slot), this.fWorld, [at(f.threat, this.tA), at(f.prey, this.tB), at(f.mate, new THREE.Vector3())]);
    } else this.focusViz.update(dt, false, this.fDir, this.fHead, 1, [1, 1, 1], this.fWorld, []);
    this.planet.update(dt);
    this.creatures.update(now);

    const u = this.planet.uniforms;
    sunDirAt(this.simTime, this.sun);
    (u.uSunDir.value as THREE.Vector3).set(this.sun[0], this.sun[1], this.sun[2]);
    u.uSeason.value = seasonAt(this.simTime);
    u.uTime.value = this.visualTime;

    // Fade the cloud shell out as the camera passes through it.
    const cam = this.rig.camera;
    const camAlt = cam.position.length() - 100;
    const cloudMat = this.planet.clouds.material as THREE.ShaderMaterial;
    const through = Math.min(1, Math.abs(camAlt - 4.5) / 2.5);
    cloudMat.uniforms.uCloudFade.value = through * through * (camAlt < 4.5 ? 0.55 : 1);

    // Exposure opens up on the night side so the dark stays readable.
    const facing = cam.position.clone().normalize().dot(u.uSunDir.value as THREE.Vector3);
    const target = 1.0 + 1.1 * (1 - Math.min(1, Math.max(0, (facing + 0.25) / 0.6)));
    this.exposure += (target - this.exposure) * Math.min(1, dt * 1.5);

    const p = this.post.uniforms;
    (p.uProjInv.value as THREE.Matrix4).copy(cam.projectionMatrixInverse);
    (p.uCamWorld.value as THREE.Matrix4).copy(cam.matrixWorld);
    (p.uCamPos.value as THREE.Vector3).copy(cam.position);
    p.uExposure.value = this.exposure;
    p.uTime.value = now / 1000;

    let query: WebGLQuery | null = null;
    if (this.timerExt && this.queries.length < 4) {
      query = this.gl.createQuery();
      if (query) this.gl.beginQuery(this.timerExt.TIME_ELAPSED_EXT, query);
    }
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(this.scene, cam);
    this.bloom.render(this.renderer, this.rt.texture, this.rt.width, this.rt.height, 3.0);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCam);
    if (query && this.timerExt) {
      this.gl.endQuery(this.timerExt.TIME_ELAPSED_EXT);
      this.queries.push(query);
    }
  }
}
