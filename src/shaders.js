// Vlastní shadery. Počítají ve view-space kvůli přesnosti float32 na velkých vzdálenostech.
import * as THREE from 'three';

const V_HEAD = '#include <common>\n#include <logdepthbuf_pars_vertex>\n';
const F_HEAD = '#include <common>\n#include <logdepthbuf_pars_fragment>\n';
const F_TAIL = '#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

const SURFACE_VERT = V_HEAD + `
varying vec2 vUv; varying vec3 vN; varying vec3 vPos; varying vec3 vObj;
void main() {
  vUv = uv; vObj = position;
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const NOISE = `
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p *= 2.07; a *= 0.5; } return s; }`;

export function sunMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: SURFACE_VERT,
    fragmentShader: F_HEAD + NOISE + `
uniform float uTime; varying vec3 vN; varying vec3 vPos; varying vec3 vObj;
void main() {
  #include <logdepthbuf_fragment>
  vec3 p = normalize(vObj);
  float t = uTime * 0.02;
  float g = fbm(p * 28.0 + vec3(t, -t, t * 0.7));
  float big = fbm(p * 5.0 - vec3(t * 0.3));
  float spots = smoothstep(0.70, 0.78, big) * smoothstep(0.55, 0.0, abs(p.y) - 0.15);
  float mu = max(dot(normalize(vN), normalize(-vPos)), 0.0);
  float limb = 0.35 + 0.65 * pow(clamp(mu, 0.0, 1.0), 0.45);
  vec3 col = mix(vec3(1.0, 0.45, 0.08), vec3(1.0, 0.92, 0.65), g);
  col *= (1.0 - spots * 0.75);
  gl_FragColor = vec4(col * limb * 1.25, 1.0);
  ${F_TAIL}
}`,
  });
}

export function earthMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      dayMap: { value: null }, nightMap: { value: null }, specMap: { value: null },
      sunDir: { value: new THREE.Vector3(1, 0, 0) }, hasNight: { value: 0 },
      normalMap: { value: null }, hasNormal: { value: 0 },
    },
    vertexShader: SURFACE_VERT,
    fragmentShader: F_HEAD + `
uniform sampler2D dayMap, nightMap, specMap, normalMap; uniform vec3 sunDir; uniform float hasNight, hasNormal;
varying vec2 vUv; varying vec3 vN; varying vec3 vPos;
// normálová mapa v tečném prostoru, tečny odvozené z derivací (jako perturbNormal2Arb v three.js)
vec3 reliefNormal(vec3 n) {
  vec3 m = texture2D(normalMap, vUv).xyz * 2.0 - 1.0; m.xy *= 0.8;
  vec3 q0 = dFdx(vPos), q1 = dFdy(vPos); vec2 st0 = dFdx(vUv), st1 = dFdy(vUv);
  vec3 q1p = cross(q1, n), q0p = cross(n, q0);
  vec3 T = q1p * st0.x + q0p * st1.x, B = q1p * st0.y + q0p * st1.y;
  float det = max(dot(T, T), dot(B, B));
  return det == 0.0 ? n : normalize(T * (m.x * inversesqrt(det)) + B * (m.y * inversesqrt(det)) + n * m.z);
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vN); float ndl = dot(n, sunDir);
  vec3 nr = hasNormal > 0.5 ? reliefNormal(n) : n;
  vec3 day = texture2D(dayMap, vUv).rgb;
  float dayF = smoothstep(-0.12, 0.2, ndl);
  vec3 col = day * max(dot(nr, sunDir), 0.0) * smoothstep(-0.05, 0.1, ndl) * 1.15 + day * 0.012;
  float spec = texture2D(specMap, vUv).r;
  vec3 h = normalize(sunDir + normalize(-vPos));
  col += spec * pow(max(dot(n, h), 0.0), 35.0) * 0.45 * step(0.0, ndl) * vec3(1.0, 0.93, 0.8);
  vec3 twilight = vec3(1.0, 0.45, 0.2) * smoothstep(0.18, 0.0, abs(ndl)) * 0.06;
  col += twilight;
  col += texture2D(nightMap, vUv).rgb * vec3(1.0, 0.85, 0.6) * 1.4 * (1.0 - dayF) * hasNight;
  gl_FragColor = vec4(col, 1.0);
  ${F_TAIL}
}`,
  });
}

export function atmosphereMaterial(color, intensity = 1.2, power = 3.5) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, sunDir: { value: new THREE.Vector3(1, 0, 0) }, intensity: { value: intensity }, power: { value: power } },
    vertexShader: SURFACE_VERT,
    fragmentShader: F_HEAD + `
uniform vec3 color; uniform vec3 sunDir; uniform float intensity, power;
varying vec3 vN; varying vec3 vPos;
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vN);
  float rim = clamp(1.0 - dot(n, normalize(-vPos)), 0.0, 1.0);
  float lit = smoothstep(-0.35, 0.45, dot(n, sunDir));
  float a = pow(rim, power) * lit * intensity;
  gl_FragColor = vec4(color * a, 1.0);
  ${F_TAIL}
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// Fresnelova slupka (heliosféra)
export function shellMaterial(color, strength) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, strength: { value: strength }, opacity: { value: 1 } },
    vertexShader: SURFACE_VERT,
    fragmentShader: F_HEAD + `
uniform vec3 color; uniform float strength, opacity; varying vec3 vN; varying vec3 vPos;
void main() {
  #include <logdepthbuf_fragment>
  float rim = clamp(1.0 - abs(dot(normalize(vN), normalize(-vPos))), 0.0, 1.0);
  gl_FragColor = vec4(color * pow(rim, 2.5) * strength * opacity, 1.0);
  ${F_TAIL}
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

// Částice obíhající po Keplerových drahách přímo na GPU (pásy planetek, Kuiperův pás)
export function orbitParticlesMaterial(size, opacity) {
  return new THREE.ShaderMaterial({
    uniforms: { uDays: { value: 0 }, uSize: { value: size }, uOpacity: { value: opacity }, uScale: { value: 1 } },
    vertexShader: V_HEAD + `
attribute vec4 el1; // a, e, i, O
attribute vec3 el2; // w, M0, n
attribute vec3 color;
uniform float uDays, uSize, uScale;
varying vec3 vColor;
void main() {
  float a = el1.x, e = el1.y, inc = el1.z, O = el1.w, w = el2.x;
  float M = radians(mod(el2.y + el2.z * uDays, 360.0));
  float E = M + e * sin(M) * (1.0 + e * cos(M));
  E = E - (E - e * sin(E) - M) / (1.0 - e * cos(E));
  float xp = a * (cos(E) - e), yp = a * sqrt(1.0 - e * e) * sin(E);
  float cw = cos(w), sw = sin(w), cO = cos(O), sO = sin(O), cI = cos(inc), sI = sin(inc);
  vec3 ecl = vec3((cw*cO - sw*sO*cI) * xp + (-sw*cO - cw*sO*cI) * yp,
                  (cw*sO + sw*cO*cI) * xp + (-sw*sO + cw*cO*cI) * yp,
                  sw*sI * xp + cw*sI * yp);
  vec4 mv = modelViewMatrix * vec4(ecl.x, ecl.z, -ecl.y, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uScale;
  vColor = color;
  #include <logdepthbuf_vertex>
}`,
    fragmentShader: F_HEAD + `
uniform float uOpacity; varying vec3 vColor;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5; float r = dot(c, c);
  if (r > 0.25) discard;
  gl_FragColor = vec4(vColor * uOpacity * (1.0 - r * 3.0), 1.0);
  ${F_TAIL}
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// Statické body se zadanou velikostí v px (size) a jasem (alpha) – hvězdy, Oortův oblak
export function starPointsMaterial({ worldSize = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 1 }, uScale: { value: 1 }, uProj: { value: 800 } },
    vertexShader: V_HEAD + `
attribute float size; attribute float alpha; attribute vec3 color;
uniform float uScale, uProj; varying vec3 vColor; varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float s = ${worldSize ? 'size * uProj / max(-mv.z, 1e-9)' : 'size'} * uScale;
  vAlpha = alpha * clamp(s * s, 0.0, 1.0);
  gl_PointSize = clamp(s, 1.0, 64.0);
  vColor = color;
  #include <logdepthbuf_vertex>
}`,
    fragmentShader: F_HEAD + `
uniform float uOpacity; varying vec3 vColor; varying float vAlpha;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float core = exp(-r * r * 5.0);
  gl_FragColor = vec4(vColor * core * vAlpha * uOpacity, 1.0);
  ${F_TAIL}
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}
