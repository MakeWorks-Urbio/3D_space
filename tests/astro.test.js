import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEG, AU_KM, jdFromMs, daysSinceJ2000, solveKepler, eclipticPosition, elementsAt, moonGeocentric, earthFromEMB,
  eclToScene, poleAxes, bodyFrame, primeMeridian, sceneToLatLon, latLonToLocal, len, dot, cross, scale, sub, norm, orbitPoints,
} from '../src/astro.js';
import { PLANETS, DWARFS, COMETS } from '../src/data/bodies.js';

const byId = (id) => [...PLANETS, ...DWARFS, ...COMETS].find((p) => p.id === id);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);

function earthScene(d) {
  return eclToScene(earthFromEMB(eclipticPosition(byId('earth').orbit, d), moonGeocentric(d)));
}

test('Juliánské datum J2000', () => {
  assert.equal(jdFromMs(Date.UTC(2000, 0, 1, 12)), 2451545.0);
  assert.equal(daysSinceJ2000(Date.UTC(2000, 0, 2, 12)), 1);
});

test('Keplerova rovnice platí i pro vysokou excentricitu', () => {
  for (const e of [0, 0.0167, 0.2056, 0.7507, 0.96714]) {
    for (let M = -3; M <= 3; M += 0.37) {
      const E = solveKepler(M, e);
      near(E - e * Math.sin(E), M, 1e-9, `e=${e} M=${M}`);
    }
  }
});

test('Poloha Země 1. 1. 2000 12:00 TT odpovídá efemeridě', () => {
  // JPL Horizons: Země ≈ (-0.1771, 0.9672, 0.0000) AU (ekliptika J2000)
  const p = earthFromEMB(eclipticPosition(byId('earth').orbit, 0), moonGeocentric(0));
  near(p[0], -0.1771, 0.003, 'x');
  near(p[1], 0.9672, 0.003, 'y');
  near(p[2], 0, 0.001, 'z');
});

test('Vzdálenosti planet od Slunce zůstávají mezi periheliem a afeliem', () => {
  for (const id of ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'ceres', 'eris']) {
    const el = byId(id).orbit;
    for (let d = -9000; d <= 18000; d += 731) {
      const k = elementsAt(el, d);
      const r = len(eclipticPosition(el, d));
      assert.ok(r >= k.a * (1 - k.e) - 1e-9 && r <= k.a * (1 + k.e) + 1e-9, `${id} d=${d} r=${r}`);
    }
  }
});

test('Mars 2025-01-16 (opozice): vzdálenost od Země ≈ 0,64 AU', () => {
  const d = daysSinceJ2000(Date.UTC(2025, 0, 16));
  const earth = earthFromEMB(eclipticPosition(byId('earth').orbit, d), moonGeocentric(d));
  const mars = eclipticPosition(byId('mars').orbit, d);
  near(len(sub(mars, earth)), 0.642, 0.02, 'Země–Mars');
});

test('Halleyova kometa: perihel 1986-02-09 ≈ 0,587 AU, afel 2023-12 ≈ 35 AU', () => {
  const el = byId('halley').orbit;
  near(len(eclipticPosition(el, daysSinceJ2000(Date.UTC(1986, 1, 9)))), 0.587, 0.01, 'perihel');
  near(len(eclipticPosition(el, daysSinceJ2000(Date.UTC(2023, 11, 9)))), 35.1, 0.3, 'afel');
});

test('Měsíc: vzdálenost v mezích a úplněk 25. 1. 2024', () => {
  for (let d = 0; d < 400; d += 3.3) {
    const r = len(moonGeocentric(d));
    assert.ok(r > 355000 && r < 407500, `d=${d} r=${r}`);
  }
  const d = daysSinceJ2000(Date.UTC(2024, 0, 25, 17, 54));
  const moon = moonGeocentric(d);
  const sunGeo = scale(earthFromEMB(eclipticPosition(byId('earth').orbit, d), moon), -1);
  // rozdíl ekliptikálních délek (fáze) – šířka Měsíce se nezapočítává
  const dLon = (Math.atan2(moon[1], moon[0]) - Math.atan2(sunGeo[1], sunGeo[0])) / DEG;
  near(Math.abs(((dLon % 360) + 540) % 360 - 180), 180, 1, 'rozdíl délek Měsíc–Slunce');
});

test('Osy tělesa jsou ortonormální a pravotočivé', () => {
  for (const p of PLANETS) {
    const a = poleAxes(p.rot.alpha0, p.rot.delta0);
    const f = bodyFrame(a, primeMeridian(p.rot, 1234.5));
    for (const v of [f.X, f.Y, f.Z]) near(len(v), 1, 1e-12, `${p.id} délka`);
    near(dot(f.X, f.Y), 0, 1e-12, `${p.id} X·Y`);
    const c = cross(f.X, f.Y);
    near(dot(c, f.Z), 1, 1e-12, `${p.id} X×Y=Z`);
  }
});

test('Rotace Země: poledne UTC na Greenwichi, léto v Praze', () => {
  const earth = byId('earth');
  const axes = poleAxes(earth.rot.alpha0, earth.rot.delta0);
  // 1. 1. 2000 12:00 UT – Slunce nad poledníkem ~0° (časová rovnice −3 min), deklinace −23°
  let d = 0;
  let f = bodyFrame(axes, primeMeridian(earth.rot, d));
  let sub = sceneToLatLon(f, scale(earthScene(d), -1));
  near(sub.lon, 0.8, 1.5, 'subsolární délka');
  near(sub.lat, -23.0, 0.5, 'subsolární šířka');
  // 21. 6. 2024 11:10 UTC – pravé poledne v Praze, výška Slunce ≈ 63,4°
  d = daysSinceJ2000(Date.UTC(2024, 5, 21, 11, 10));
  f = bodyFrame(axes, primeMeridian(earth.rot, d));
  const l = latLonToLocal(50.087, 14.421);
  const up = [0, 1, 2].map((i) => f.X[i] * l[0] + f.Y[i] * l[1] + f.Z[i] * l[2]);
  const elev = Math.asin(dot(up, norm(scale(earthScene(d), -1)))) / DEG;
  near(elev, 63.4, 0.7, 'výška Slunce v Praze');
});

test('Body dráhy leží na elipse a uzavírají ji', () => {
  const pts = orbitPoints(byId('halley').orbit, 0, 200);
  near(len(sub(pts[0], pts[pts.length - 1])), 0, 1e-9, 'uzavřená');
  assert.equal(pts.length, 201);
  assert.ok(AU_KM > 1.49e8);
});
