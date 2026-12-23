// GLSL for the planet. Colours are authored in sRGB through S() and shaded in linear HDR.

export const COMMON = /* glsl */ `
#define RP 100.0
#define CLOUD_ALT 4.5

vec3 S(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }
#define SAND S(0.86, 0.79, 0.63)

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

float fbm3(vec3 p) {
  return (vnoise(p) * 0.5 + vnoise(p * 2.03 + 7.1) * 0.25 + vnoise(p * 4.11 + 13.7) * 0.125) / 0.875;
}

float fbm4(vec3 p) {
  return (vnoise(p) * 0.5 + vnoise(p * 2.03 + 7.1) * 0.25 + vnoise(p * 4.11 + 13.7) * 0.125 + vnoise(p * 8.27 + 3.9) * 0.0625) / 0.9375;
}

// Soft posterise: flat dabs with feathered edges.
float poster(float v, float steps) {
  float q = v * steps;
  float f = floor(q);
  return (f + smoothstep(0.3, 0.7, q - f)) / steps;
}

// Sun colour at a surface point, by sun elevation: warm at the terminator, pale at noon.
vec3 sunColorAt(float mu) {
  return mix(S(1.0, 0.55, 0.33), S(1.0, 0.93, 0.82), smoothstep(-0.02, 0.42, mu));
}

float dayAt(float mu) { return smoothstep(-0.12, 0.1, mu); }

float cloudDensity(vec3 d, float cover, float t) {
  vec3 drift = vec3(t * 0.011, t * 0.004, -t * 0.008);
  vec3 p = d * 11.0 + drift;
  float warp = vnoise(d * 4.0 + 19.0 + drift * 0.3);
  float n = fbm4(p + 2.2 * warp);
  // Break large sheets into cells and streets.
  float cells = vnoise(d * 34.0 + drift * 2.0 + warp * 3.0);
  n = n * 0.82 + cells * 0.18;
  float th = 0.98 - cover * 0.6;
  return smoothstep(th, th + 0.2, n) * smoothstep(0.02, 0.25, cover);
}

// Screen-space derivative bump: perturb normal n by the gradient of height h.
vec3 bumpNormal(vec3 pos, vec3 n, float h, float scale) {
  vec3 dpx = dFdx(pos), dpy = dFdy(pos);
  float hx = dFdx(h), hy = dFdy(h);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 g = sign(det) * (hx * r1 + hy * r2);
  return normalize(abs(det) * n - scale * g);
}
`;

const FIELD_UNIFORMS = /* glsl */ `
uniform samplerCube uHeight;
uniform samplerCube uClimate;
uniform samplerCube uDynA;
uniform samplerCube uDynB;
uniform float uDynMix;
uniform float uSeason;
uniform float uTime;
uniform float uPixelAngle;
uniform vec3 uSunDir;
varying vec3 vPos;
`;

export const TERRAIN_VERT = /* glsl */ `
uniform samplerCube uHeight;
uniform float uSeg;
uniform float uPixelAngle;
attribute vec3 aGrid; // i, j, face
varying vec3 vPos;

vec3 faceVec(float f, float a, float b) {
  if (f < 0.5) return vec3(1.0, -b, -a);
  if (f < 1.5) return vec3(-1.0, -b, a);
  if (f < 2.5) return vec3(a, 1.0, b);
  if (f < 3.5) return vec3(a, -1.0, -b);
  if (f < 4.5) return vec3(a, -b, 1.0);
  return vec3(-a, -b, -1.0);
}

// Vertices on odd multiples of 'step' slide one step towards the face centre. The rule is mirror
// symmetric, so the two faces sharing an edge always agree and no cracks open.
float snapUp(float i, float step) {
  float odd = mod(i / step, 2.0);
  return i + odd * step * (i < uSeg * 0.5 ? 1.0 : -1.0);
}

void main() {
  // Continuous level of detail: as quads shrink below a few pixels, fold the grid onto the next coarser
  // one. Folded triangles become degenerate and cost nothing to rasterise; nothing ever pops.
  vec3 d0 = normalize(position);
  float dist = length(cameraPosition - d0 * 100.0);
  float q = dist * uPixelAngle * 6.0 / (157.08 / uSeg);
  vec2 g0 = aGrid.xy;
  vec2 g1 = vec2(snapUp(g0.x, 1.0), snapUp(g0.y, 1.0));
  vec2 g2 = vec2(snapUp(g1.x, 2.0), snapUp(g1.y, 2.0));
  vec2 g3 = vec2(snapUp(g2.x, 4.0), snapUp(g2.y, 4.0));
  vec2 g = mix(mix(mix(g0, g1, smoothstep(1.0, 1.5, q)), g2, smoothstep(2.0, 3.0, q)), g3, smoothstep(4.0, 6.0, q));
  vec2 ab = tan((2.0 * g - uSeg) / uSeg * 0.7853981634);
  vec3 d = normalize(faceVec(aGrid.z, ab.x, ab.y));
  // Sea level is a floor: the coastline itself is decided per pixel in the fragment shaders.
  float e = max(textureLod(uHeight, d, 0.0).a, 0.0);
  vec3 p = d * (100.0 + e);
  vPos = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const SHELL_VERT = /* glsl */ `
uniform float uRadius;
uniform float uSink;
varying vec3 vPos;
void main() {
  // The ocean sits a hair below sea level, more so with distance, so the terrain (floored at sea
  // level, and coarser far away) always wins the depth test wherever it is drawn.
  vec3 d = normalize(position);
  float dist = length(cameraPosition - d * uRadius);
  vec3 p = d * (uRadius - uSink * (0.012 + 0.00006 * dist));
  vPos = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const TERRAIN_FRAG = /* glsl */ `
${FIELD_UNIFORMS}
${COMMON}

void main() {
  vec3 dir = normalize(vPos);
  vec4 hn = texture(uHeight, dir);
  float elev = hn.a;
  if (elev < 0.0) discard;
  vec3 N = normalize(hn.xyz);
  vec4 clim = texture(uClimate, dir);
  vec4 dyn = mix(texture(uDynA, dir), texture(uDynB, dir), uDynMix);
  float dist = length(cameraPosition - vPos);
  float px = max(dist * uPixelAngle, 1e-4);
  vec3 wp = dir * RP;

  // Octave weights: each band fades in once its wavelength covers a few pixels.
  float wB = smoothstep(2.0, 8.0, 2.4 / px);
  float wC = smoothstep(3.0, 14.0, 0.6 / px);
  float wD = smoothstep(3.0, 14.0, 0.15 / px);
  float wE = smoothstep(3.0, 14.0, 0.04 / px);

  float nA = fbm3(wp * 0.11);
  float nA2 = fbm3(wp * 0.13 + 41.0);
  // Rotated domains so the value-noise lattices of different bands never line up.
  vec3 wq = vec3(dot(wp, vec3(0.36, 0.48, -0.8)), dot(wp, vec3(-0.8, 0.6, 0.0)), dot(wp, vec3(0.48, 0.64, 0.6)));
  float nB = vnoise(wp * 0.42 + 3.3) * 0.65 + vnoise(wq * 0.9 + 1.3) * 0.35;
  float nC = 0.5, nD = 0.5, nE = 0.5;
  if (wC > 0.0) nC = vnoise(wq * 1.7 + 9.1) * 0.6 + vnoise(wp * 3.3 + 4.4) * 0.4;
  if (wD > 0.0) nD = vnoise(wp * 6.5 + 1.7) * 0.6 + vnoise(wq * 12.7 + 8.2) * 0.4;
  if (wE > 0.0) nE = vnoise(wq * 26.0 + 5.3) * 0.6 + vnoise(wp * 51.0 + 2.9) * 0.4;

  float e = max(elev, 0.0);
  float landW = max(clim.a, 0.2);
  float T = clim.r + 0.22 * dir.y * uSeason - 0.07 * e + (nA - 0.5) * 0.12 + (nB - 0.5) * 0.05 * wB;
  float M = mix(clim.g, dyn.b, 0.35) + (nA2 - 0.5) * 0.22 + (nB - 0.5) * 0.08 * wB;
  float veg = dyn.r / landW;
  float cover = smoothstep(0.16, 0.34, veg + (nA - 0.5) * 0.3 + (nB - 0.5) * 0.3 * wB + (nC - 0.5) * 0.26 * wC);

  vec3 lushCold = mix(S(0.60, 0.60, 0.50), S(0.29, 0.40, 0.34), smoothstep(0.25, 0.65, M));
  vec3 lushTemp = mix(S(0.64, 0.65, 0.42), S(0.33, 0.46, 0.30), smoothstep(0.30, 0.70, M));
  vec3 lushHot = mix(S(0.74, 0.65, 0.40), S(0.23, 0.40, 0.29), smoothstep(0.30, 0.72, M));
  float tA = smoothstep(0.22, 0.42, T);
  float tB = smoothstep(0.55, 0.78, T);
  vec3 lush = mix(mix(lushCold, lushTemp, tA), lushHot, tB);
  vec3 bareHot = mix(S(0.84, 0.71, 0.51), S(0.52, 0.38, 0.29), smoothstep(0.45, 0.8, M));
  vec3 bare = mix(mix(S(0.50, 0.49, 0.46), S(0.56, 0.48, 0.37), tA), bareHot, tB);
  vec3 alb = mix(bare, lush, cover);

  // Paint: dabs, warm/cool drift, and finer brush grain close up.
  float dab = poster(nB * 0.6 + nC * 0.4 * wC + 0.2 * (1.0 - wC), 4.0);
  alb *= 0.84 + 0.3 * mix(nA, dab, 0.6 * wB);
  alb = mix(alb, alb * vec3(1.10, 1.0, 0.88), (nA2 - 0.5) * 0.9);
  // Close up: tufts and dabs in flat steps, tinted warm or cool, then fine grain.
  float tuft = poster(nC * 0.55 + nD * 0.45 * wD + 0.22 * (1.0 - wD), 3.0);
  float fleck = poster(nD * 0.5 + nE * 0.5 * wE + 0.25 * (1.0 - wE), 3.0);
  alb *= 1.0 + (tuft - 0.5) * 0.42 * wC * (0.45 + 0.55 * cover) + (fleck - 0.5) * 0.3 * wD;
  alb = mix(alb, alb * vec3(0.86, 1.0, 0.94), (tuft - 0.5) * 0.7 * wC * cover);
  alb *= 1.0 + (nE - 0.5) * 0.16 * wE;

  float slope = 1.0 - dot(N, dir);
  float rock = smoothstep(0.045, 0.14, slope + (nB - 0.5) * 0.04) + smoothstep(2.6, 3.5, e);
  rock = clamp(rock, 0.0, 1.0);
  vec3 rockCol = mix(S(0.45, 0.42, 0.40), S(0.62, 0.56, 0.48), poster(nC * 0.5 + nB * 0.5, 3.0));
  alb = mix(alb, rockCol, rock * 0.85);

  vec3 sand = SAND * (0.92 + 0.16 * nC);
  float beach = smoothstep(0.10, 0.03, elev + (nB - 0.5) * 0.06);
  alb = mix(alb, sand, beach);
  alb = mix(alb, SAND * 0.86, smoothstep(0.03, 0.0, elev));

  float snow = smoothstep(0.17, 0.10, T + slope * 0.6 + (nC - 0.5) * 0.04 * wC) * step(0.0, elev);
  alb = mix(alb, S(0.93, 0.93, 0.91) * (0.94 + 0.1 * nB), snow);

  // Detail normal fades in at low altitude.
  float h = nC * wC * 0.10 + nD * wD * 0.035 + nE * wE * 0.01;
  N = bumpNormal(vPos, N, h, 1.0 - 0.6 * snow);

  float mu = dot(dir, uSunDir);
  float day = dayAt(mu);
  vec3 sunCol = sunColorAt(mu) * 2.3;
  float ndl = dot(N, uSunDir);
  float lit = smoothstep(-0.2, 0.6, ndl);
  lit = mix(lit, poster(lit, 3.0), 0.4);

  // Cloud shadow from the same density function the cloud shell uses.
  vec3 cd = normalize(vPos + uSunDir * ((CLOUD_ALT - e) / max(mu, 0.3)));
  float cc = mix(texture(uDynA, cd).g, texture(uDynB, cd).g, uDynMix);
  float shadow = 1.0 - 0.62 * cloudDensity(cd, cc, uTime);

  vec3 amb = mix(S(0.12, 0.16, 0.30) * 0.5, S(0.56, 0.63, 0.76) * 0.72, day);
  amb *= 0.8 + 0.2 * dot(N, dir);
  vec3 col = alb * (amb + sunCol * lit * day * shadow);
  gl_FragColor = vec4(col, 1.0);
}
`;

export const OCEAN_FRAG = /* glsl */ `
${FIELD_UNIFORMS}
${COMMON}

void main() {
  vec3 dir = normalize(vPos);
  float elev = texture(uHeight, dir).a;
  float depth = max(-elev, 0.0);
  vec4 clim = texture(uClimate, dir);
  vec3 V = normalize(cameraPosition - vPos);
  float dist = length(cameraPosition - vPos);
  float px = max(dist * uPixelAngle, 1e-4);
  vec3 wp = dir * RP;
  float t = uTime;

  float wB = smoothstep(1.2, 4.0, 1.6 / px);
  float wC = smoothstep(1.2, 4.0, 0.4 / px);
  float n1 = vnoise(wp * 0.6 + vec3(t * 0.11, t * 0.05, -t * 0.09));
  float wD = smoothstep(1.2, 4.0, 0.11 / px);
  float n2 = 0.5, n3 = 0.5;
  if (wC > 0.0) n2 = vnoise(wp * 2.4 - vec3(t * 0.21, -t * 0.16, t * 0.12));
  if (wD > 0.0) n3 = vnoise(wp * 9.0 + vec3(t * 0.4, t * 0.3, t * 0.35));
  float h = n1 * 0.5 * wB + n2 * 0.16 * wC + n3 * 0.04 * wD;
  vec3 N = bumpNormal(vPos, dir, h, 0.36);

  float mu = dot(dir, uSunDir);
  float day = dayAt(mu);
  vec3 sunCol = sunColorAt(mu) * 2.3;

  float df = 1.0 - exp(-max(depth, 0.0) * 1.15);
  vec3 water = mix(S(0.33, 0.58, 0.57), S(0.15, 0.37, 0.46), smoothstep(0.0, 0.42, df));
  water = mix(water, S(0.07, 0.19, 0.31), smoothstep(0.45, 1.0, df));
  water *= 0.9 + 0.2 * poster(vnoise(wp * 0.25 + 11.0) * 0.6 + n1 * 0.4, 4.0);

  vec3 cd = normalize(vPos + uSunDir * (CLOUD_ALT / max(mu, 0.3)));
  float cc = mix(texture(uDynA, cd).g, texture(uDynB, cd).g, uDynMix);
  float shadow = 1.0 - 0.6 * cloudDensity(cd, cc, uTime);

  float ndl = smoothstep(-0.1, 0.55, dot(N, uSunDir));
  vec3 amb = mix(S(0.10, 0.14, 0.28) * 0.45, S(0.56, 0.63, 0.76) * 0.6, day);
  // The last sliver of water thins out over wet sand so the waterline matches the terrain shader.
  water = mix(SAND * 0.86, water, smoothstep(0.0, 0.07, depth));
  vec3 col = water * (amb + sunCol * ndl * day * shadow * 0.85);

  // Sky reflection and sun glint.
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 sky = mix(S(0.06, 0.09, 0.18), mix(S(0.90, 0.60, 0.44), S(0.66, 0.76, 0.84), smoothstep(0.0, 0.4, mu)), day);
  col = mix(col, sky, fres * 0.6);
  vec3 H = normalize(uSunDir + V);
  float sp = pow(max(dot(N, H), 0.0), 110.0) * 1.5 + pow(max(dot(N, H), 0.0), 16.0) * 0.12;
  col += sunCol * sp * day * shadow;

  // Shore foam in drifting bands.
  float shoreN = vnoise(wp * 2.2 + vec3(0.0, t * 0.12, 0.0));
  float band = smoothstep(0.13, 0.0, depth + (shoreN - 0.5) * 0.09);
  float lace = smoothstep(0.42, 0.62, vnoise(wp * 5.0 + vec3(t * 0.15, 0.0, -t * 0.1)) * 0.6 + band * 0.55);
  float foam = band * mix(0.55, lace, wC);
  col = mix(col, S(0.94, 0.92, 0.86) * (amb + sunCol * day * shadow * 0.7), foam * 0.8);

  // Sea ice near the poles, following the season.
  float Ts = clim.r + 0.22 * dir.y * uSeason;
  float ice = smoothstep(0.13, 0.07, Ts + (vnoise(wp * 0.5 + 7.0) - 0.5) * 0.08 + (n2 - 0.5) * 0.02);
  col = mix(col, S(0.88, 0.91, 0.92) * (amb + sunCol * ndl * day * shadow), ice);

  gl_FragColor = vec4(col, 1.0);
}
`;

export const CLOUD_FRAG = /* glsl */ `
${FIELD_UNIFORMS}
uniform float uCloudFade;
${COMMON}

void main() {
  vec3 dir = normalize(vPos);
  float cover = mix(texture(uDynA, dir).g, texture(uDynB, dir).g, uDynMix);
  float d = cloudDensity(dir, cover, uTime);
  if (d < 0.004) discard;
  float mu = dot(dir, uSunDir);
  float day = dayAt(mu);
  // Density a little way towards the sun: thick there means this side is in shade.
  float d2 = cloudDensity(normalize(dir + uSunDir * 0.02), cover, uTime);
  float lit = clamp(1.0 - d2 * 0.85 + (1.0 - d) * 0.35, 0.0, 1.0);
  lit = mix(lit, poster(lit, 3.0), 0.5);
  vec3 sunCol = sunColorAt(mu) * 2.1;
  vec3 amb = mix(S(0.10, 0.13, 0.26) * 0.55, S(0.60, 0.66, 0.78) * 0.7, day);
  vec3 shade = mix(S(0.62, 0.64, 0.72), S(0.97, 0.96, 0.93), lit);
  vec3 col = shade * (amb + sunCol * day * (0.2 + 0.8 * lit));
  gl_FragColor = vec4(col, smoothstep(0.0, 0.7, d) * 0.9 * uCloudFade);
}
`;

export const POST_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Atmosphere, sky, tonemap and finish in one full-screen pass. */
export const POST_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tBloom;
uniform float uBloom;
uniform mat4 uProjInv;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uExposure;
uniform float uTime;
uniform vec2 uRes;
varying vec2 vUv;
${COMMON}

#define RA 108.0
#define HS 1.6
const vec3 BETA_R = vec3(0.0042, 0.0095, 0.021);
const float BETA_M = 0.003;
const float PI = 3.14159265;

vec2 raySphere(vec3 o, vec3 d, float r) {
  float b = dot(o, d);
  float c = dot(o, o) - r * r;
  float h = b * b - c;
  if (h < 0.0) return vec2(1e9, -1e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

float chap(float x, float mu) {
  float c = sqrt(1.5707963 * x);
  return c / ((c - 1.0) * mu + 1.0);
}

// Density integral from p towards the sun, and a soft planet shadow.
vec2 sunDepth(vec3 p) {
  float r = length(p);
  float mu = dot(p, uSunDir) / r;
  float rho = exp(-(r - RP) / HS);
  if (mu >= 0.0) return vec2(rho * HS * chap(r / HS, mu), 1.0);
  float r0 = r * sqrt(max(0.0, 1.0 - mu * mu));
  float d = HS * (2.0 * exp(-(max(r0, RP - 2.0) - RP) / HS) * chap(r0 / HS, 0.0) - rho * chap(r / HS, -mu));
  return vec2(max(d, 0.0), smoothstep(RP - 0.6, RP + 3.2, r0));
}

void main() {
  vec4 scene = texture(tColor, vUv);
  float depth = texture(tDepth, vUv).r;
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 vfar = uProjInv * vec4(ndc, 1.0, 1.0);
  vec3 rdV = normalize(vfar.xyz / vfar.w);
  vec3 rd = normalize((uCamWorld * vec4(rdV, 0.0)).xyz);
  vec3 ro = uCamPos;
  bool sky = depth >= 0.999999;
  float sceneDist = 1e9;
  if (!sky) {
    vec4 vp = uProjInv * vec4(ndc, depth * 2.0 - 1.0, 1.0);
    sceneDist = length(vp.xyz / vp.w);
  }

  vec3 col = scene.rgb;
  float cosT = dot(rd, uSunDir);

  if (sky) {
    // Deep indigo space, sparse stars, soft sun.
    col = S(0.035, 0.04, 0.075) * (0.7 + 0.3 * rd.y);
    vec3 sp = rd * 160.0;
    vec3 id = floor(sp);
    float hsh = hash13(id);
    vec3 f = fract(sp) - 0.5;
    float star = step(0.9965, hsh) * smoothstep(0.32, 0.0, length(f)) * (0.4 + 0.6 * hash13(id + 9.0));
    col += star * mix(S(0.8, 0.85, 1.0), S(1.0, 0.88, 0.75), hash13(id + 3.0)) * 0.9;
    col += sunColorAt(0.6) * (smoothstep(0.99965, 0.99985, cosT) * 14.0 + pow(max(cosT, 0.0), 900.0) * 1.2);
  }

  vec2 ta = raySphere(ro, rd, RA);
  float t0 = max(ta.x, 0.0);
  float t1 = min(ta.y, sceneDist);
  if (t1 > t0) {
    float ds = (t1 - t0) / float(ATM_STEPS);
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float od = 0.0;
    vec3 sumR = vec3(0.0);
    vec3 sumA = vec3(0.0);
    vec3 ext = BETA_R + BETA_M * 1.1;
    for (int i = 0; i < ATM_STEPS; i++) {
      vec3 p = ro + rd * (t0 + (float(i) + jit) * ds);
      float r = length(p);
      float rho = exp(-(r - RP) / HS);
      od += rho * ds;
      vec2 sd = sunDepth(p);
      vec3 att = exp(-ext * (od + sd.x * 5.0));
      sumR += rho * att * sd.y * ds;
      // Ambient fill stands in for multiple scattering and night airglow.
      float local = dot(p, uSunDir) / r;
      sumA += rho * exp(-ext * od) * ds * (0.05 + 0.5 * smoothstep(-0.35, 0.25, local));
    }
    float pr = 3.0 / (16.0 * PI) * (1.0 + cosT * cosT);
    float g = 0.62;
    float pm = (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * cosT, 1.5));
    vec3 sunI = S(1.0, 0.95, 0.88) * 26.0;
    vec3 inscatter = sunI * sumR * (BETA_R * pr + BETA_M * pm) + sumA * BETA_R * S(0.75, 0.8, 1.0) * 2.4;
    vec3 trans = exp(-ext * od);
    col = col * trans + inscatter;
  }

  col += texture(tBloom, vUv).rgb * uBloom;

  // Tonemap and grade.
  col = 1.0 - exp(-col * uExposure);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.35);
  col += S(0.10, 0.12, 0.22) * 0.25 * (1.0 - smoothstep(0.0, 0.35, l));
  col = mix(vec3(l), col, 1.06);
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));

  // Paper grain and vignette.
  vec2 gp = gl_FragCoord.xy;
  float grain = hash13(vec3(floor(gp * 0.75), 1.0)) - 0.5 + (hash13(vec3(gp, floor(uTime * 12.0))) - 0.5) * 0.5;
  col += grain * 0.022;
  vec2 q = vUv - 0.5;
  col *= 1.0 - dot(q, q) * 0.42;
  gl_FragColor = vec4(col, 1.0);
}
`;

export const CREATURE_VERT = /* glsl */ `
uniform samplerCube uHeight;
uniform float uLerp;
uniform float uTime;
uniform float uPixelAngle;
uniform float uMinPx;
uniform vec3 uSunDir;
attribute vec3 aP0;
attribute vec3 aP1;
attribute vec3 aH0;
attribute vec3 aH1;
attribute vec4 aA; // size, speed fraction, energy fraction, age
attribute vec4 aB; // diet, flags, seed, speed gene
attribute vec3 aCol;
attribute vec3 aGlow;
attribute float aPart; // 0 body, 1 eye, 2 ear
varying vec3 vN;
varying vec3 vLocal;
varying vec3 vCol;
varying vec3 vGlow;
varying vec3 vWorld;
varying vec4 vMisc; // part, far, seed, energy
varying vec2 vSun; // sun elevation at the creature, local normal y

#define CY 0.25

void main() {
  float size = aA.x;
  vec3 up0 = normalize(mix(aP0, aP1, uLerp));
  // Far creatures are drawn by the dot pass instead; collapse this mesh so it costs nothing.
  float far0 = uMinPx * length(cameraPosition - up0 * 100.0) * uPixelAngle / max(size, 1e-3);
  if (size <= 0.0 || far0 > 2.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 hd = mix(aH0, aH1, uLerp);
  vec4 hn = textureLod(uHeight, up0, 0.0);
  vec3 up = normalize(mix(up0, normalize(hn.xyz), 0.6));
  vec3 fwd = normalize(hd - up * dot(hd, up));
  // (side, up, fwd) must be right-handed or the mesh is mirrored and its winding flips.
  vec3 right = cross(up, fwd);
  vec3 base = up0 * (100.0 + max(hn.a, 0.0));

  // Never smaller than a few pixels: from orbit a creature reads as a soft dot, and grows into its
  // real body as the camera approaches. One continuous function, no switch.
  float dist = length(cameraPosition - base);
  float minSize = uMinPx * dist * uPixelAngle;
  float far = smoothstep(0.6, 2.2, minSize / size);
  float sc = max(size, minSize) * (0.6 + 0.4 * smoothstep(0.0, 25.0, aA.w)) * (1.0 - smoothstep(1.7, 2.2, minSize / size));

  float diet = aB.x;
  float eat = step(0.5, mod(aB.y, 2.0));
  float seed = aB.z;
  float sg = aB.w;
  float sf = aA.y;
  vec3 p = position;
  float sn = smoothstep(0.12, 0.5, p.z);
  // Carnivores get a longer, narrower snout and taller ears; fast lines are slimmer.
  p.x *= 1.0 - 0.35 * diet * sn;
  p.y = CY + (p.y - CY) * (1.0 - 0.3 * diet * sn);
  p.z += 0.14 * diet * sn;
  if (aPart > 1.5) p.y = CY + 0.17 + (p.y - CY - 0.17) * (0.45 + 1.2 * diet);
  p.x *= 1.12 - 0.3 * sg;
  p.z *= 0.92 + 0.3 * sg;
  // Gait: hop and tail sway scale with speed; idle breathing; head dips to graze.
  float ph = uTime * (4.0 + 5.0 * sg) + seed * 6.2832;
  p.y += abs(sin(ph)) * 0.07 * sf;
  p.x += sin(ph * 0.5 + p.z * 5.0) * 0.045 * sf * (0.6 - p.z);
  p.y *= 1.0 + 0.03 * sin(uTime * 1.7 + seed * 40.0);
  p.y -= 0.07 * sn * eat * (1.0 - sf);
  p = mix(p, vec3(p.x, p.y, p.z) * vec3(1.15, 1.0, 0.8), far); // rounder when it is just a dot

  vec3 world = base + (right * p.x + up * p.y + fwd * p.z) * sc;
  vN = normalize(right * normal.x + up * normal.y + fwd * normal.z);
  vLocal = position;
  vCol = aCol;
  vGlow = aGlow;
  vWorld = world;
  vMisc = vec4(aPart, far, seed, aA.z);
  vSun = vec2(dot(up0, uSunDir), normal.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const CREATURE_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform float uTime;
varying vec3 vN;
varying vec3 vLocal;
varying vec3 vCol;
varying vec3 vGlow;
varying vec3 vWorld;
varying vec4 vMisc;
varying vec2 vSun;
${COMMON}

void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vWorld);
  float part = vMisc.x, far = vMisc.y, seed = vMisc.z, energy = vMisc.w;
  float day = dayAt(vSun.x);
  vec3 sunCol = sunColorAt(vSun.x) * 2.3;

  vec3 base = vCol;
  float mk = poster(vnoise(vLocal * vec3(9.0, 9.0, 7.0) + seed * 50.0), 2.0);
  base *= mix(0.72, 1.06, mk);
  base = mix(base, base * 1.35 + 0.04, smoothstep(0.05, -0.55, vSun.y));
  // Two-tone markings: paler belly, darker saddle stripe along the back.
  float belly = smoothstep(0.23, 0.1, vLocal.y);
  float saddle = smoothstep(0.09, 0.02, abs(vLocal.x)) * smoothstep(0.03, 0.1, vLocal.y - 0.25) * smoothstep(-0.35, -0.1, vLocal.z) * (1.0 - smoothstep(0.1, 0.3, vLocal.z));
  base = mix(base, base * 1.22 + 0.035, belly * 0.7);
  base *= 1.0 - 0.2 * saddle;
  if (part > 0.5 && part < 1.5) base = S(0.09, 0.08, 0.11);
  else if (part > 1.5) base = mix(base * 0.8, base * vec3(1.1, 0.8, 0.82), 0.5);
  base = mix(base, vec3(dot(base, vec3(0.3, 0.6, 0.1))), 0.5 * smoothstep(0.3, 0.05, energy));

  float lit = smoothstep(-0.2, 0.6, dot(N, uSunDir));
  lit = mix(lit, poster(lit, 3.0), 0.5);
  vec3 amb = mix(S(0.12, 0.16, 0.30) * 0.55, S(0.56, 0.63, 0.76) * 0.75, day);
  vec3 col = base * (amb + sunCol * lit * day);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  col += rim * mix(S(0.12, 0.16, 0.3) * 0.4, S(0.6, 0.66, 0.78) * 0.3, day);
  if (part > 0.5 && part < 1.5) col += S(0.85, 0.82, 0.76) * pow(max(dot(N, normalize(uSunDir + V)), 0.0), 24.0) * 0.55 * day;
  // As a distant dot: flat, a little brighter, so species colour stays readable.
  col = mix(col, vCol * (amb * 1.35 + sunCol * day * 0.8), far);

  // Bioluminescence after dark: spots up close, the whole dot from afar.
  float night = 1.0 - day;
  float spots = smoothstep(0.55, 0.7, vnoise(vLocal * vec3(8.0, 8.0, 6.0) + seed * 91.0 + 3.0));
  float pulse = 0.65 + 0.35 * sin(uTime * 1.6 + seed * 37.0);
  col += vGlow * night * pulse * (spots * 9.0 * (1.0 - far) + 0.35 + far * 5.5);
  gl_FragColor = vec4(col, 1.0);
}
`;

export const DOT_VERT = /* glsl */ `
uniform samplerCube uHeight;
uniform float uLerp;
uniform float uTime;
uniform float uPixelAngle;
uniform float uMinPx;
uniform vec3 uSunDir;
attribute vec3 aP0;
attribute vec3 aP1;
attribute vec4 aA;
attribute vec4 aB;
attribute vec3 aCol;
attribute vec3 aGlow;
varying vec2 vQ;
varying vec3 vCol;
varying vec3 vGlow;
varying vec2 vSun; // sun elevation, seed

void main() {
  float size = aA.x;
  vec3 up0 = normalize(mix(aP0, aP1, uLerp));
  float dist = length(cameraPosition - up0 * 100.0);
  float minSize = uMinPx * dist * uPixelAngle;
  float k = smoothstep(1.3, 2.0, minSize / max(size, 1e-3));
  if (size <= 0.0 || k <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float e = max(textureLod(uHeight, up0, 0.0).a, 0.0);
  float r = max(size, minSize) * 0.42 * k;
  vec3 base = up0 * (100.0 + e + r * 0.6);
  vec3 cr = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 cu = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 world = base + (cr * position.x + cu * position.y) * r;
  vQ = position.xy;
  vCol = aCol;
  vGlow = aGlow;
  vSun = vec2(dot(up0, uSunDir), aB.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const DOT_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vQ;
varying vec3 vCol;
varying vec3 vGlow;
varying vec2 vSun;
${COMMON}

void main() {
  float d = dot(vQ, vQ);
  if (d > 1.0) discard;
  float day = dayAt(vSun.x);
  vec3 amb = mix(S(0.12, 0.16, 0.30) * 0.55, S(0.56, 0.63, 0.76) * 0.75, day);
  vec3 col = vCol * (amb * 1.35 + sunColorAt(vSun.x) * 2.3 * day * 0.8) * (1.0 - 0.25 * d);
  float pulse = 0.65 + 0.35 * sin(uTime * 1.6 + vSun.y * 37.0);
  col += vGlow * (1.0 - day) * pulse * 5.8;
  gl_FragColor = vec4(col, 1.0);
}
`;

export const SHADOW_VERT = /* glsl */ `
uniform samplerCube uHeight;
uniform float uLerp;
uniform float uPixelAngle;
uniform float uMinPx;
attribute vec3 aP0;
attribute vec3 aP1;
attribute vec3 aH0;
attribute vec3 aH1;
attribute vec4 aA;
varying vec2 vQ;
varying float vFade;

void main() {
  float size = aA.x;
  vec3 up0 = normalize(mix(aP0, aP1, uLerp));
  float far0 = uMinPx * length(cameraPosition - up0 * 100.0) * uPixelAngle / max(size, 1e-3);
  if (size <= 0.0 || far0 > 2.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 hd = mix(aH0, aH1, uLerp);
  vec4 hn = textureLod(uHeight, up0, 0.0);
  vec3 up = normalize(mix(up0, normalize(hn.xyz), 0.6));
  vec3 fwd = normalize(hd - up * dot(hd, up));
  vec3 right = cross(up, fwd);
  vec3 base = up0 * (100.0 + max(hn.a, 0.0)) + up * (0.05 + 0.03 * size);
  float sc = size * (0.6 + 0.4 * smoothstep(0.0, 25.0, aA.w));
  vQ = position.xy;
  vFade = 1.0 - smoothstep(1.2, 2.0, far0);
  vec3 world = base + (right * position.x * 0.5 + fwd * position.y * 0.62) * sc;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const SHADOW_FRAG = /* glsl */ `
varying vec2 vQ;
varying float vFade;
void main() {
  float d = dot(vQ, vQ);
  float a = (1.0 - smoothstep(0.0, 1.0, d));
  a *= a;
  gl_FragColor = vec4(0.05, 0.045, 0.07, 0.42 * a * vFade);
}
`;
