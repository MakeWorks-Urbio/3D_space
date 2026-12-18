// Čistě výpočetní astronomie – bez závislosti na Three.js (testovatelné v Node).
// Scéna: 1 jednotka = 1 AU, osa Y = severní pól ekliptiky.
// Převod ekliptika (x, y, z) -> scéna (x, z, -y).

export const DEG = Math.PI / 180;
export const AU_KM = 149597870.7;
export const LY_AU = 63241.077;
export const J2000 = 2451545.0;
const EPS = 23.43928 * DEG; // sklon ekliptiky

export const jdFromMs = (ms) => ms / 86400000 + 2440587.5;
export const msFromJd = (jd) => (jd - 2440587.5) * 86400000;
export const daysSinceJ2000 = (ms) => jdFromMs(ms) - J2000;

// --- vektory [x, y, z] ---
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const norm = (a) => scale(a, 1 / len(a));

export function solveKepler(M, e) {
  M = (((M + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  let E = e < 0.8 ? M : Math.PI * (M < 0 ? -1 : 1);
  for (let i = 0; i < 60; i++) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-13) break;
  }
  return E;
}

// Dráhové elementy v čase d (dny od J2000). Podporuje dva formáty:
//  JPL (Standish): {a:[v,rate], e, I, L, varpi, O}  – rate za juliánské století
//  epochový:       {a, e, I, O, w, M0, epoch}       – úhly ve stupních, epoch = JD
export function elementsAt(el, d) {
  if (Array.isArray(el.a)) {
    const T = d / 36525;
    const v = (k) => el[k][0] + el[k][1] * T;
    const varpi = v('varpi'), O = v('O');
    return { a: v('a'), e: v('e'), I: v('I'), O, w: varpi - O, M: v('L') - varpi };
  }
  const n = 0.9856076686 / Math.pow(el.a, 1.5);
  return { a: el.a, e: el.e, I: el.I, O: el.O, w: el.w, M: el.M0 + n * (d - (el.epoch - J2000)) };
}

// Poloha v rovině dráhy -> ekliptikální souřadnice (AU)
export function orbitToEcliptic(k, E) {
  const xp = k.a * (Math.cos(E) - k.e);
  const yp = k.a * Math.sqrt(1 - k.e * k.e) * Math.sin(E);
  const cw = Math.cos(k.w * DEG), sw = Math.sin(k.w * DEG);
  const cO = Math.cos(k.O * DEG), sO = Math.sin(k.O * DEG);
  const cI = Math.cos(k.I * DEG), sI = Math.sin(k.I * DEG);
  return [
    (cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp,
    (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp,
    sw * sI * xp + cw * sI * yp,
  ];
}

export function eclipticPosition(el, d) {
  const k = elementsAt(el, d);
  return orbitToEcliptic(k, solveKepler(k.M * DEG, k.e));
}

// Body elipsy dráhy (ekliptika, AU) – pro vykreslení čáry
export function orbitPoints(el, d, n = 360) {
  const k = elementsAt(el, d);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    // rovnoměrně v excentrické anomálii, hustěji u perihelia pro protáhlé dráhy
    const t = (i / n) * 2 * Math.PI - Math.PI;
    const E = k.e > 0.5 ? Math.sign(t) * Math.PI * Math.pow(Math.abs(t) / Math.PI, 1.6) : t;
    pts.push(orbitToEcliptic(k, E));
  }
  return pts;
}

export const eclToScene = (v) => [v[0], v[2], -v[1]];

export function eqToScene(v) {
  const ce = Math.cos(EPS), se = Math.sin(EPS);
  return eclToScene([v[0], v[1] * ce + v[2] * se, -v[1] * se + v[2] * ce]);
}

export function radecToEq(raDeg, decDeg) {
  const ra = raDeg * DEG, dec = decDeg * DEG;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

export const radecToScene = (ra, dec) => eqToScene(radecToEq(ra, dec));

// Měsíc (Meeus, zkrácená řada) – geocentrická ekliptikální poloha v km
export function moonGeocentric(d) {
  const r = (x) => x * DEG;
  const L = 218.316 + 13.176396 * d;
  const D = r(297.850 + 12.190749 * d);
  const M = r(357.529 + 0.98560028 * d);
  const Mp = r(134.963 + 13.064993 * d);
  const F = r(93.272 + 13.22935 * d);
  const lon = r(L + 6.289 * Math.sin(Mp) + 1.274 * Math.sin(2 * D - Mp) + 0.658 * Math.sin(2 * D)
    + 0.214 * Math.sin(2 * Mp) - 0.186 * Math.sin(M) - 0.114 * Math.sin(2 * F));
  const lat = r(5.128 * Math.sin(F) + 0.281 * Math.sin(Mp + F) + 0.278 * Math.sin(Mp - F) + 0.173 * Math.sin(2 * D - F));
  const dist = 385001 - 20905 * Math.cos(Mp) - 3699 * Math.cos(2 * D - Mp) - 2956 * Math.cos(2 * D) - 570 * Math.cos(2 * Mp);
  return [dist * Math.cos(lat) * Math.cos(lon), dist * Math.cos(lat) * Math.sin(lon), dist * Math.sin(lat)];
}

// Země = barycentrum Země–Měsíc minus podíl Měsíce (poměr hmot 1:81.3)
export function earthFromEMB(emb, moonKm) {
  return sub(emb, scale(moonKm, 1 / 82.3 / AU_KM));
}

// Orientace tělesa podle IAU: pól (alpha0, delta0) a nultý poledník W.
// Vrací osy ve scéně: N (uzel rovníku), P (sever), Z = N × P.
export function poleAxes(alpha0, delta0) {
  const P = radecToEq(alpha0, delta0);
  const N = [-Math.sin(alpha0 * DEG), Math.cos(alpha0 * DEG), 0];
  const Ps = eqToScene(P), Ns = eqToScene(N);
  return { N: Ns, P: Ps, Z: cross(Ns, Ps) };
}

// Lokální rámec tělesa otočený o W (stupně): X = nultý poledník, Y = sever, -Z = 90° v. d.
export function bodyFrame(axes, Wdeg) {
  const c = Math.cos(Wdeg * DEG), s = Math.sin(Wdeg * DEG);
  return {
    X: sub(scale(axes.N, c), scale(axes.Z, s)),
    Y: axes.P,
    Z: [axes.Z[0] * c + axes.N[0] * s, axes.Z[1] * c + axes.N[1] * s, axes.Z[2] * c + axes.N[2] * s],
  };
}

export function latLonToLocal(latDeg, lonDeg) {
  const la = latDeg * DEG, lo = lonDeg * DEG;
  return [Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)];
}

export function sceneToLatLon(frame, v) {
  const u = norm(v);
  const x = dot(u, frame.X), y = dot(u, frame.Y), z = dot(u, frame.Z);
  return { lat: Math.asin(Math.max(-1, Math.min(1, y))) / DEG, lon: Math.atan2(-z, x) / DEG };
}

// Rotace (stupně) v daném čase: W0 + Wd * d
export const primeMeridian = (rot, d) => rot.W0 + rot.Wd * d;
