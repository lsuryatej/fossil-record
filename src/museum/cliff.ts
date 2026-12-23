import { skeleton } from './bones'
import type { Collection } from './collection'
import { REACH, WIDE, type Layout } from './layout'

const VERT = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;      // pixels
uniform vec3 uView;     // cliff x at the left edge, row at the bottom edge, pixels per cliff unit
uniform float uRowPx;   // pixels per row
uniform float uTop;     // rows deposited so far
uniform float uRows;
uniform vec4 uAir;      // warmth, dust, plants, pixel ratio
uniform vec3 uLift;     // hovered species, chosen species, how strongly
uniform vec4 uBreak;    // centre in pixels, radius, live world behind
uniform sampler2D uAge; // warmth, dust, plants, population per row
uniform sampler2D uForm; // relief, bone, distance to the rim, unused
uniform sampler2D uTint; // species colour
uniform sampler2D uWho;  // species id
out vec4 o;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return s; }
float fold(float x) { return 15. * sin(x * .0041 + .6) + 7. * sin(x * .0113 + 2.1) + 2.2 * sin(x * .031 + 4.); }
vec3 srgb(float r, float g, float b) { return pow(vec3(r, g, b) / 255., vec3(2.2)); }

/** Beds: uneven bands of rows. Returns the band's number and the place inside it, 0 at its base. */
vec2 bed(float row) {
  float q = row / 7.5 + 1.1 * sin(row * .043) + .7 * sin(row * .117 + 1.);
  return vec2(floor(q), fract(q));
}

vec3 rock(float row, float x, out float tough) {
  float k = clamp(row / uRows, 0., 1.);
  vec4 age = texture(uAge, vec2(k, .5));
  float warm = age.r * 2. - 1.;
  float wob = 1.6 * (fbm(vec2(x * .012, row * .05)) - .5);
  vec2 b = bed(row + wob * 3.);
  float h = hash(vec2(b.x, 3.)), h2 = hash(vec2(b.x, 9.));
  tough = h2;
  vec3 brick = srgb(186., 74., 52.), rust = srgb(140., 45., 44.), mustard = srgb(222., 160., 62.), peach = srgb(232., 164., 128.);
  vec3 teal = srgb(112., 146., 146.), mauve = srgb(134., 96., 116.), slate = srgb(82., 92., 108.), chalk = srgb(214., 206., 200.);
  vec3 hot = h < .34 ? brick : h < .56 ? mustard : h < .8 ? rust : peach;
  vec3 cold = h < .36 ? teal : h < .62 ? mauve : h < .84 ? slate : chalk;
  vec3 c = mix(cold, hot, smoothstep(-.42, .3, warm + (h2 - .5) * .5));
  c *= .84 + .3 * age.b * 1.6;
  // Laminations and grain.
  float lam = noise(vec2(x * .006 + b.x * 7., (row + wob) * 3.1));
  c *= .84 + .3 * lam;
  c = mix(c, c * vec3(1.12, .98, .9), noise(vec2(x * .02, row * .3)));
  float grain = noise(vec2(x, row * uRowPx / uView.z) * 1.7) * .6 + hash(floor(gl_FragCoord.xy / uAir.w)) * .4;
  c *= .88 + .24 * grain;
  // Pebble beds.
  if (h2 > .9) { vec2 g = vec2(x * .11, row * .75); vec2 i = floor(g), f = fract(g) - .5; float r = length(f - (hash(i) - .5) * .4); c = mix(c, c * 1.5 + .02, smoothstep(.32, .22, r) * step(.45, hash(i + 4.))); }
  // Impact clay: a pale line, then a dark one.
  float d = age.g;
  c = mix(c, srgb(30., 18., 26.), smoothstep(.25, .6, d) * .96);
  float early = texture(uAge, vec2(k + 3. / uRows, .5)).g;
  c = mix(c, srgb(240., 212., 160.), smoothstep(.3, .6, early) * (1. - smoothstep(.1, .3, d)));
  // Basement under the first day.
  if (row < 0.) { float g = fbm(vec2(x * .03, row * .11)); c = mix(srgb(64., 38., 46.), srgb(96., 62., 66.), g) * (.8 + .4 * grain); tough = .5; }
  return c;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, gl_FragCoord.y);
  float x = uView.x + px.x / uView.z;
  float level = uView.y + px.y / uRowPx, row = level - fold(x);
  float rough = 2.2 * (fbm(vec2(x * .03, uTop * .02)) - .5);
  float top = uTop + rough;

  // Broken away around the chosen fossil, so the live world shows through.
  float shard = 0., edge = 0.;
  if (uBreak.z > 0.) {
    vec2 cell = vec2(x * .02, level * uRowPx / uView.z * .02);
    float n = fbm(cell * 1.3) * .8 + noise(cell * 6.) * .2;
    shard = uBreak.z - length((px - uBreak.xy) / uRes.y) - (n - .5) * .7;
    if (shard > 0.) { o = vec4(0.); return; }
    edge = smoothstep(-.05, 0., shard);
  }

  if (row > top) {
    float v = px.y / uRes.y;
    vec3 high = mix(srgb(120., 178., 190.), srgb(104., 150., 178.), smoothstep(.5, 0., uAir.x)), low = mix(srgb(236., 224., 196.), srgb(244., 206., 160.), uAir.x);
    vec3 c = mix(low, high, smoothstep(.45, 1.05, v));
    float cloud = smoothstep(.52, .78, fbm(vec2(px.x / uRes.y * 1.6 + uTop * .004, v * 7.)));
    c = mix(c, c * 1.12 + .05, cloud * .7);
    c = mix(c, mix(srgb(96., 42., 36.), srgb(44., 24., 32.), v), smoothstep(0., .7, uAir.y));
    c *= .985 + .03 * hash(floor(px / uAir.w));
    o = vec4(pow(c, vec3(1. / 2.2)), 1.); return;
  }

  float tough;
  vec3 c = rock(row, x, tough);
  // Hard beds stand proud and throw a shadow on the soft ones below.
  float t1, t2; float eps = 2.2;
  vec2 b0 = bed(row), b1 = bed(row + eps), b2 = bed(row - eps);
  t1 = hash(vec2(b1.x, 9.)); t2 = hash(vec2(b2.x, 9.));
  float ledge = (t2 - t1) * .5;
  float gully = fbm(vec2(x * .018, level * .012)) - fbm(vec2(x * .018 + .12, level * .012 - .03));
  c *= clamp(1. + ledge * .55 + gully * 2.3, .4, 1.6);
  float crack = abs(noise(vec2(x * .035 + 3. * noise(vec2(x * .05, level * .05)), level * .02)) - .5);
  c *= mix(1., mix(.5, 1., smoothstep(0., .012, crack)), smoothstep(.5, .7, noise(vec2(x * .011, level * .013) + 40.)));

  // Fossils. The texture is drawn unfolded, so they bend with the beds.
  vec2 uv = vec2(x / ${WIDE}., row / uRows);
  if (uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) {
    vec4 f = texture(uForm, uv);
    float shade = texture(uForm, uv + vec2(-3., 3. * uView.z / uRowPx * .4) / vec2(${WIDE}., uRows)).b;
    c *= 1. - .5 * f.b * (1. - f.r) ;
    if (f.r > .02) {
      vec2 d = vec2(1. / ${WIDE}., 1. / uRows);
      float hx = texture(uForm, uv + vec2(d.x, 0.)).r - texture(uForm, uv - vec2(d.x, 0.)).r;
      float hy = texture(uForm, uv + vec2(0., d.y)).r - texture(uForm, uv - vec2(0., d.y)).r;
      vec3 n = normalize(vec3(-hx * 2.4, -hy * 1.4, 1.));
      vec3 l = normalize(vec3(-.55, .7, .62));
      float lit = max(dot(n, l), 0.), id = floor(texture(uWho, uv).r * 255. + .5);
      vec3 tint = pow(texture(uTint, uv).rgb, vec3(2.2));
      // Agate: rings that follow the outline.
      float deep = 1. - sqrt(max(0., 1. - f.r * f.r)); // even steps inward from the rim
      float ring = deep * 6.5 + .8 * fbm(vec2(x * .022, row * .045)) + .12 * noise(vec2(x * .12, row * .2));
      float r1 = smoothstep(.0, .1, fract(ring)) * smoothstep(1., .8, fract(ring));
      float rid = hash(vec2(floor(ring), id));
      vec3 dark = tint * tint * .62, pale = mix(tint, srgb(244., 226., 204.), .5);
      vec3 m = mix(dark, rid < .3 ? dark * 1.7 : rid < .72 ? tint * .85 : pale, .25 + .75 * r1);
      float vein = abs(noise(vec2(x * .07 + 2. * noise(vec2(x * .02, row * .1)), row * .09)) - .5);
      m = mix(m, srgb(246., 230., 208.), .5 * smoothstep(.022, .0, vein));
      m *= .9 + .2 * noise(vec2(x * .7, row * .9));
      m *= .5 + .85 * lit;
      m += srgb(255., 246., 230.) * pow(max(dot(reflect(-l, n), vec3(0., 0., 1.)), 0.), 26.) * .3;
      // The skeleton.
      vec2 e = vec2(1.2 / ${WIDE}., 1.2 / uRows);
      float bone = f.g, under = texture(uForm, uv + vec2(-e.x, e.y)).g;
      m = mix(m, m * .3, smoothstep(.1, .8, under) * (1. - bone) * .8);
      float bl = texture(uForm, uv + vec2(e.x, -e.y)).g;
      m = mix(m, srgb(255., 245., 224.) * (.72 + .45 * clamp(bone - bl + .5, 0., 1.)), bone);
      float on = uLift.z * (id == uLift.y ? 1. : 0.) + (id == uLift.x ? 1. : 0.);
      m *= 1. + .32 * min(on, 1.);
      if (uLift.y > 0. && id != uLift.y) m = mix(m, c, .45 * uLift.z);
      c = mix(c * .35, m, smoothstep(.02, .16, f.r));
    }
  }
  // Fresh ground at the top: green when plants are thick.
  float skin = smoothstep(3.2, .0, top - row);
  c = mix(c, mix(srgb(150., 112., 66.), srgb(92., 122., 66.), smoothstep(.1, .5, uAir.z)) * (.8 + .4 * noise(vec2(x * .4, row))), skin * .9);
  c *= 1. - .3 * smoothstep(9., 3., top - row) * (1. - skin);
  c = mix(c, c * srgb(150., 90., 80.) * 1.6, smoothstep(0., .8, uAir.y) * .5);
  c = mix(c, srgb(24., 12., 16.), edge);
  o = vec4(pow(c, vec3(1. / 2.2)), 1.);
}`

export interface View { x: number; row: number; px: number; rowPx: number }

/** Rock and fossils in one full-screen shader. Draws only when asked. */
export class Cliff {
  readonly gl: WebGL2RenderingContext
  private held: WebGLTexture[] = []
  private u: Record<string, WebGLUniformLocation | null> = {}
  view: View = { x: 0, row: 0, px: 1, rowPx: 1 }
  top = 0
  hover = 0; chosen = 0; strength = 0
  hole = { x: 0, y: 0, r: 0 }
  ratio = 1
  private layout: Layout

  constructor(readonly canvas: HTMLCanvasElement, private col: Collection, layout: Layout, private tint: (id: number) => [number, number, number], private aspect: number) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false })
    if (!gl) throw new Error('This browser cannot draw the cliff')
    this.gl = gl
    const make = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader'); return s }
    const p = gl.createProgram()!
    gl.attachShader(p, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'program')
    gl.useProgram(p)
    for (const n of ['uRes', 'uView', 'uRowPx', 'uTop', 'uRows', 'uAir', 'uLift', 'uBreak', 'uAge', 'uForm', 'uTint', 'uWho']) this.u[n] = gl.getUniformLocation(p, n)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'p'); gl.vertexAttribPointer(gl.getAttribLocation(p, 'p'), 2, gl.FLOAT, false, 0, 0)

    const age = new Uint8Array(col.rows * 4)
    for (let i = 0; i < col.rows; i++) age.set([col.warm[i] / 0.18 * 127 + 127, col.dust[i] * 255, col.plants[i] * 255, (col.population[i] / col.cap) * 255], i * 4)
    this.texture(0, col.rows, 1, age, gl.LINEAR); gl.uniform1i(this.u.uAge, 0)
    this.fossils(layout, tint)
    this.layout = layout
    gl.uniform1f(this.u.uRows, col.rows)
  }

  private texture(unit: number, w: number, h: number, data: Uint8Array | HTMLCanvasElement, filter: number): void {
    const gl = this.gl
    if (this.held[unit]) gl.deleteTexture(this.held[unit])
    this.held[unit] = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, this.held[unit])
    if (data instanceof Uint8Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  /** Paint every spindle, branch and skeleton into textures, once. */
  private fossils(layout: Layout, tint: (id: number) => [number, number, number]): void {
    const { gl, col } = this
    const W = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)), H = Math.min(3072, col.rows * 4), kx = W / WIDE, ky = H / col.rows
    const form = new Uint8Array(W * H * 4), colour = new Uint8Array(W * H * 4), who = new Uint8Array(W * H * 4)
    const span = (y: number, x: number, half: number, id: number, rgb: [number, number, number], flat = 1) => {
      if (y < 0 || y >= H) return
      const cx = x * kx, h = Math.max(half * kx, 1), halo = 9 * kx
      for (let i = Math.max(0, Math.floor(cx - h - halo)); i <= Math.min(W - 1, cx + h + halo); i++) {
        const d = Math.abs(i - cx) / h, o = (y * W + i) * 4
        if (d < 1) {
          const v = Math.sqrt(1 - d * d) * flat * 255
          if (v >= form[o]) { form[o] = v; colour.set(rgb, o); who[o] = id }
          form[o + 2] = 255
        } else form[o + 2] = Math.max(form[o + 2], 255 * (1 - (Math.abs(i - cx) - h) / halo) ** 2)
        if (!who[o]) { colour.set(rgb, o); who[o] = id }
      }
    }
    layout.places.forEach((p) => {
      const rgb = tint(p.s.id), mother = layout.byId.get(p.s.parent), id = p.s.id & 255
      for (let y = Math.floor(p.s.from * ky); y < (p.s.from + p.half.length) * ky; y++) {
        const k = y / ky - p.s.from, a = Math.max(0, Math.floor(k)), f = k - a
        const h = (p.half[a] ?? 1) * (1 - f) + (p.half[Math.min(a + 1, p.half.length - 1)] ?? 1) * f
        const close = p.s.died >= 0 ? Math.min(1, Math.sqrt(Math.max(0, p.half.length - 1 - k) / 5)) : 1, open = Math.min(1, Math.sqrt(Math.max(0, k + 0.3) / 6))
        span(y, p.x, Math.max(1.1, h * close * (mother ? 1 : open)), id, rgb, Math.min(1, 0.45 + h / 14))
      }
      // The branch: an S from the mother's side to the daughter's foot.
      if (mother) {
        const y0 = (p.s.from - REACH) * ky, y1 = p.s.from * ky
        for (let y = Math.floor(y0); y <= y1; y++) {
          const t = (y - y0) / (y1 - y0), e = t * t * (3 - 2 * t), x = mother.x + (p.x - mother.x) * e, slope = Math.abs(p.x - mother.x) * 6 * t * (1 - t) / ((y1 - y0) || 1)
          {
            const half = 2.4 + slope * 5, a = Math.max(Math.min(mother.x, p.x) - 2.4, x - half), b = Math.min(Math.max(mother.x, p.x) + 2.4, x + half)
            span(y, (a + b) / 2, (b - a) / 2, id, rgb, 0.7)
          }
        }
      }
    })
    // Skeletons, each at its species' widest point, on a canvas the same size.
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H
    const c = cv.getContext('2d', { willReadFrequently: true })!
    c.fillStyle = c.strokeStyle = '#fff'
    for (const p of layout.places) {
      const wide = p.half[Math.round(p.lie) - p.s.from] ?? 0, room = Math.max(wide * 1.95, 30)
      if (wide < 9) continue
      c.save(); c.translate(p.x * kx, H - p.lie * ky)
      // Undo the texture's stretch so animals keep their proportions on screen.
      c.scale(kx * room, ky * room * this.aspect)
      c.rotate(((p.s.id * 37) % 50 - 25) / 60); if (p.s.id % 2) c.scale(-1, 1)
      skeleton(c, p.s, 1.1); c.restore()
    }
    const bones = c.getImageData(0, 0, W, H).data
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) form[(y * W + x) * 4 + 1] = bones[((H - 1 - y) * W + x) * 4 + 3]
    this.texture(1, W, H, form, gl.LINEAR); this.texture(2, W, H, colour, gl.LINEAR); this.texture(3, W, H, who, gl.NEAREST)
    gl.uniform1i(this.u.uForm, 1); gl.uniform1i(this.u.uTint, 2); gl.uniform1i(this.u.uWho, 3)
  }

  /** Redraw the skeletons when a turned phone or resized window changes how rows and widths compare. */
  reshape(aspect: number): void {
    if (Math.abs(aspect / this.aspect - 1) < 0.15) return
    this.aspect = aspect
    this.fossils(this.layout, this.tint)
  }

  at(a: number[], row: number): number { return a[Math.min(a.length - 1, Math.max(0, Math.round(row)))] ?? 0 }

  draw(): void {
    const { gl, u, col, view: v } = this, w = this.canvas.width, h = this.canvas.height, r = this.ratio
    gl.viewport(0, 0, w, h)
    gl.uniform2f(u.uRes, w, h); gl.uniform3f(u.uView, v.x, v.row, v.px * r); gl.uniform1f(u.uRowPx, v.rowPx * r); gl.uniform1f(u.uTop, this.top)
    gl.uniform4f(u.uAir, this.at(col.warm, this.top) / 0.36 + 0.5, this.at(col.dust, this.top), this.at(col.plants, this.top), r)
    gl.uniform3f(u.uLift, this.hover & 255, this.chosen & 255, this.strength)
    gl.uniform4f(u.uBreak, this.hole.x * r, h - this.hole.y * r, this.hole.r, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}
