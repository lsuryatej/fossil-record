import * as THREE from 'three';

const VERT = /* glsl */ `
uniform samplerCube uHeight;
uniform vec3 uCenter;
uniform vec3 uFwd;
uniform vec3 uRight;
uniform float uRange;
attribute vec2 aPolar; // radius 0..1, angle from heading
varying vec2 vPolar;
void main() {
  float r = aPolar.x * uRange / 100.0;
  vec3 d = normalize(uCenter + (uFwd * cos(aPolar.y) + uRight * sin(aPolar.y)) * r);
  float e = max(textureLod(uHeight, d, 0.0).a, 0.0);
  vPolar = aPolar;
  gl_Position = projectionMatrix * viewMatrix * vec4(d * (100.0 + e + 0.22), 1.0);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vPolar;
void main() {
  float r = vPolar.x;
  float ring = smoothstep(0.93, 0.975, r) * (1.0 - smoothstep(0.985, 1.0, r));
  // Faint inner range marks so the scale reads even when the outer ring is off screen.
  float inner = (1.0 - smoothstep(0.0, 0.012, abs(r - 0.33))) + (1.0 - smoothstep(0.0, 0.012, abs(r - 0.66)));
  // The forward wedge: where the creature is looking for food and testing the ground.
  float wedge = (1.0 - smoothstep(0.5, 0.95, abs(vPolar.y))) * (1.0 - 0.6 * r) * step(0.02, r);
  float edge = 1.0 - smoothstep(0.85, 1.0, r);
  float a = (0.07 * wedge * smoothstep(0.0, 0.15, r) + 0.3 * ring + 0.07 * inner * edge) * uOpacity;
  gl_FragColor = vec4(uColor * 1.6, a);
}
`;

/** Ground overlay for the followed creature: its sensing range, heading wedge, and lines to what it has noticed. */
export class FocusViz {
  readonly group = new THREE.Group();
  private disc: THREE.Mesh;
  private lines: THREE.LineSegments;
  private linePos: Float32Array;
  private lineCol: Float32Array;
  private mat: THREE.ShaderMaterial;
  private fade = 0;

  constructor(uHeight: THREE.IUniform) {
    const RINGS = 28, SEG = 96;
    const polar: number[] = [];
    const idx: number[] = [];
    for (let k = 0; k <= RINGS; k++) {
      for (let s = 0; s <= SEG; s++) polar.push(k / RINGS, -Math.PI + (s / SEG) * Math.PI * 2);
    }
    for (let k = 0; k < RINGS; k++) {
      for (let s = 0; s < SEG; s++) {
        const a = k * (SEG + 1) + s, b = a + 1, c = a + SEG + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('aPolar', new THREE.Float32BufferAttribute(polar, 2));
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((polar.length / 2) * 3), 3));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uHeight,
        uCenter: { value: new THREE.Vector3(0, 1, 0) },
        uFwd: { value: new THREE.Vector3(1, 0, 0) },
        uRight: { value: new THREE.Vector3(0, 0, 1) },
        uRange: { value: 10 },
        uColor: { value: new THREE.Color(1, 1, 1) },
        uOpacity: { value: 0 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -12,
    });
    this.disc = new THREE.Mesh(g, this.mat);
    this.disc.frustumCulled = false;
    this.disc.renderOrder = 5;

    this.linePos = new Float32Array(3 * 2 * 3);
    this.lineCol = new Float32Array(3 * 2 * 3);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3));
    lg.setAttribute('color', new THREE.BufferAttribute(this.lineCol, 3));
    this.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 6;
    this.group.add(this.disc, this.lines);
    this.group.visible = false;
  }

  /**
   * @param targets up to three world positions (threat, prey, mate); null entries are skipped.
   */
  update(
    dt: number, active: boolean, center: THREE.Vector3, fwd: THREE.Vector3, range: number, color: ArrayLike<number>,
    origin: THREE.Vector3, targets: (THREE.Vector3 | null)[],
  ): void {
    this.fade += ((active ? 1 : 0) - this.fade) * Math.min(1, dt * 5);
    this.group.visible = this.fade > 0.01;
    if (!this.group.visible) return;
    const u = this.mat.uniforms;
    u.uOpacity.value = this.fade;
    if (!active) return;
    (u.uCenter.value as THREE.Vector3).copy(center);
    (u.uFwd.value as THREE.Vector3).copy(fwd);
    (u.uRight.value as THREE.Vector3).crossVectors(fwd, center).normalize();
    u.uRange.value = range;
    (u.uColor.value as THREE.Color).setRGB(color[0], color[1], color[2]);
    const cols = [[1.6, 0.5, 0.4], [1.7, 1.1, 0.4], [1.5, 0.8, 1.3]];
    for (let k = 0; k < 3; k++) {
      const t = targets[k];
      const o = k * 6;
      if (!t) { this.linePos.fill(0, o, o + 6); continue; }
      this.linePos[o] = origin.x; this.linePos[o + 1] = origin.y; this.linePos[o + 2] = origin.z;
      this.linePos[o + 3] = t.x; this.linePos[o + 4] = t.y; this.linePos[o + 5] = t.z;
      for (let j = 0; j < 2; j++) { this.lineCol[o + j * 3] = cols[k][0]; this.lineCol[o + j * 3 + 1] = cols[k][1]; this.lineCol[o + j * 3 + 2] = cols[k][2]; }
    }
    this.lines.geometry.getAttribute('position').needsUpdate = true;
    this.lines.geometry.getAttribute('color').needsUpdate = true;
  }
}
