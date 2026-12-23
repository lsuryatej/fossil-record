import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = texture(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
         + texture(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  if (uThreshold > 0.0) {
    float l = max(c.r, max(c.g, c.b));
    c *= smoothstep(uThreshold, uThreshold * 1.8, l);
    c = min(c, vec3(40.0));
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

const UP = /* glsl */ `
uniform sampler2D tSrc;
uniform sampler2D tAdd;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = texture(tSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture(tSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb
         + texture(tSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture(tSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb;
  gl_FragColor = vec4(c * 0.25 + texture(tAdd, vUv).rgb, 1.0);
}
`;

/** Small bloom: threshold, four half-steps down, then back up adding each level. */
export class Bloom {
  private levels: THREE.WebGLRenderTarget[] = [];
  private ups: THREE.WebGLRenderTarget[] = [];
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  readonly count: number;

  constructor(private type: THREE.TextureDataType, count = 4) {
    this.count = count;
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    const mk = (frag: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this.down = mk(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } });
    this.up = mk(UP, { tSrc: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.quad = new THREE.Mesh(tri, this.down);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  get texture(): THREE.Texture {
    return this.ups[0].texture;
  }

  resize(w: number, h: number): void {
    for (const t of [...this.levels, ...this.ups]) t.dispose();
    this.levels = [];
    this.ups = [];
    const mk = (i: number) =>
      new THREE.WebGLRenderTarget(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)), {
        type: this.type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        depthBuffer: false, stencilBuffer: false,
      });
    for (let i = 0; i < this.count; i++) this.levels.push(mk(i));
    for (let i = 0; i < this.count - 1; i++) this.ups.push(mk(i));
  }

  render(renderer: THREE.WebGLRenderer, src: THREE.Texture, srcW: number, srcH: number, threshold: number): void {
    this.quad.material = this.down;
    let tex = src, w = srcW, h = srcH;
    for (let i = 0; i < this.count; i++) {
      this.down.uniforms.tSrc.value = tex;
      (this.down.uniforms.uTexel.value as THREE.Vector2).set(0.5 / w, 0.5 / h);
      this.down.uniforms.uThreshold.value = i === 0 ? threshold : 0;
      renderer.setRenderTarget(this.levels[i]);
      renderer.render(this.scene, this.cam);
      tex = this.levels[i].texture;
      w = this.levels[i].width;
      h = this.levels[i].height;
    }
    this.quad.material = this.up;
    for (let i = this.count - 2; i >= 0; i--) {
      const lower = i === this.count - 2 ? this.levels[i + 1] : this.ups[i + 1];
      this.up.uniforms.tSrc.value = lower.texture;
      this.up.uniforms.tAdd.value = this.levels[i].texture;
      (this.up.uniforms.uTexel.value as THREE.Vector2).set(1 / lower.width, 1 / lower.height);
      renderer.setRenderTarget(this.ups[i]);
      renderer.render(this.scene, this.cam);
    }
  }
}
