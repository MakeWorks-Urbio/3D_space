// Okolí: pásy planetek, Kuiperův pás, Oortův oblak, heliosféra, hvězdná obloha, okolní hvězdy, Galaxie.
import * as THREE from 'three';
import * as A from './astro.js';
import { BRIGHT_STARS, CONSTELLATIONS, NEARBY_STARS, GALAXY, DEEP_SKY } from './data/stars.js';
import { orbitParticlesMaterial, starPointsMaterial, shellMaterial } from './shaders.js';

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += Math.random(); return (u - 3) / 1.22; };

// Barva hvězdy z indexu B−V (přibližně)
export function bvToColor(bv) {
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  const x = t / 100;
  const r = x <= 66 ? 255 : 329.7 * Math.pow(x - 60, -0.1332);
  const g = x <= 66 ? 99.47 * Math.log(x) - 161.1 : 288.1 * Math.pow(x - 60, -0.0755);
  const b = x >= 66 ? 255 : x <= 19 ? 0 : 138.5 * Math.log(x - 10) - 305;
  const c = (v) => Math.max(0, Math.min(255, v)) / 255;
  return new THREE.Color(c(r), c(g), c(b));
}

function pointsGeometry(n, attrs) {
  const g = new THREE.BufferGeometry();
  for (const [name, size, arr] of attrs) g.setAttribute(name, new THREE.BufferAttribute(arr, size));
  if (!g.attributes.position) g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  return g;
}

// --- Pásy na Keplerových drahách (GPU) ---
function beltPoints(n, gen, size, opacity) {
  const el1 = new Float32Array(n * 4), el2 = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const p = gen(i);
    el1.set([p.a, p.e, p.i * A.DEG, p.O * A.DEG], i * 4);
    el2.set([p.w * A.DEG, p.M0, 0.9856076686 / Math.pow(p.a, 1.5)], i * 3);
    col.set(p.c, i * 3);
  }
  const pts = new THREE.Points(pointsGeometry(n, [['el1', 4, el1], ['el2', 3, el2], ['color', 3, col]]), orbitParticlesMaterial(size, opacity));
  pts.frustumCulled = false;
  return pts;
}

const rockColor = (k = 1) => { const v = (0.45 + Math.random() * 0.4) * k; return [v * 1.05, v * 0.95, v * 0.85]; };

function mainBelt() {
  const gaps = [[2.065, 0.03], [2.502, 0.025], [2.825, 0.02], [2.958, 0.015], [3.279, 0.02]];
  return beltPoints(26000, () => {
    let a;
    do { a = 2.1 + Math.pow(Math.random(), 0.9) * 1.25; } while (gaps.some(([g, w]) => Math.abs(a - g) < w * (0.6 + Math.random() * 0.6)));
    return { a, e: Math.random() * 0.22, i: Math.abs(gauss()) * 7, O: Math.random() * 360, w: Math.random() * 360, M0: Math.random() * 360, c: rockColor(0.8) };
  }, 1.3, 0.7);
}

function trojans() {
  const Lj = 34.39644051; // střední délka Jupiteru v J2000
  return beltPoints(7000, (k) => {
    const O = Math.random() * 360;
    const lam = Lj + (k % 2 ? 60 : -60) + gauss() * 11;
    return { a: 5.2026 + gauss() * 0.05, e: Math.random() * 0.08, i: Math.abs(gauss()) * 10, O, w: 0, M0: lam - O, c: rockColor(0.7) };
  }, 1.6, 0.7);
}

function kuiperBelt() {
  return beltPoints(16000, (k) => {
    const r = Math.random();
    if (r < 0.25) return { a: 39.45 + gauss() * 0.2, e: 0.1 + Math.random() * 0.2, i: Math.abs(gauss()) * 10, O: Math.random() * 360, w: Math.random() * 360, M0: Math.random() * 360, c: [0.75, 0.62, 0.55] }; // plutina
    if (r < 0.85) return { a: 42 + Math.random() * 5.5, e: Math.random() * 0.1, i: Math.abs(gauss()) * (Math.random() < 0.5 ? 2 : 12), O: Math.random() * 360, w: Math.random() * 360, M0: Math.random() * 360, c: [0.8, 0.6, 0.5] }; // klasický
    return { a: 50 + Math.random() * 60, e: 0.3 + Math.random() * 0.35, i: Math.abs(gauss()) * 15, O: Math.random() * 360, w: Math.random() * 360, M0: Math.random() * 360, c: [0.55, 0.6, 0.7] }; // rozptýlený disk
  }, 1.8, 0.75);
}

function staticPoints(n, gen, worldSize = false) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = gen(i);
    pos.set(p.p, i * 3); col.set(p.c, i * 3); size[i] = p.s; alpha[i] = p.a;
  }
  const pts = new THREE.Points(pointsGeometry(n, [['position', 3, pos], ['color', 3, col], ['size', 1, size], ['alpha', 1, alpha]]), starPointsMaterial({ worldSize }));
  pts.frustumCulled = false;
  return pts;
}

function randomDir() {
  const z = 2 * Math.random() - 1, t = Math.random() * 2 * Math.PI, s = Math.sqrt(1 - z * z);
  return [s * Math.cos(t), z, s * Math.sin(t)];
}

export function createEnvironment(scene) {
  const labels = []; // {name, pos, kind, show(camDistSun) -> bool, info}
  const gc = v3(A.radecToScene(...GALAXY.centerRaDec)).normalize();
  const ngp = v3(A.radecToScene(...GALAXY.northPoleRaDec)).normalize();
  const gy = new THREE.Vector3().crossVectors(ngp, gc).normalize();
  const galPoint = (l, b) => gc.clone().multiplyScalar(Math.cos(b) * Math.cos(l)).add(gy.clone().multiplyScalar(Math.cos(b) * Math.sin(l))).add(ngp.clone().multiplyScalar(Math.sin(b)));

  // --- pásy ---
  const belts = { main: mainBelt(), trojans: trojans(), kuiper: kuiperBelt() };
  for (const b of Object.values(belts)) scene.add(b);

  const oort = staticPoints(20000, () => {
    const r = Math.exp(Math.log(2000) + Math.random() * Math.log(50));
    const d = randomDir();
    return { p: [d[0] * r, d[1] * r, d[2] * r], c: [0.6, 0.75, 1.0], s: 1.5, a: 0.3 };
  });
  scene.add(oort);

  // --- heliosféra: rázová vlna a heliopauza, protažená po směru mezihvězdného větru ---
  const helio = new THREE.Group();
  const nose = v3(A.eclToScene([Math.cos(255.4 * A.DEG) * Math.cos(5.2 * A.DEG), Math.sin(255.4 * A.DEG) * Math.cos(5.2 * A.DEG), Math.sin(5.2 * A.DEG)]));
  const ts = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), shellMaterial('#3aa0ff', 0.35)); ts.scale.set(90, 90, 110);
  const hp = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), shellMaterial('#a070ff', 0.3)); hp.scale.set(120, 120, 190);
  hp.position.z = -40; ts.position.z = -12;
  helio.add(ts, hp);
  helio.lookAt(nose); // +Z k „nosu“; posunutí do −Z vytvoří ohon
  scene.add(helio);
  labels.push({ name: 'Heliopauza', pos: nose.clone().multiplyScalar(122), kind: 'region', id: 'helio', range: [150, 3000] });
  labels.push({ name: 'Rázová vlna', pos: nose.clone().multiplyScalar(-0).add(new THREE.Vector3().crossVectors(nose, ngp).normalize().multiplyScalar(90)), kind: 'region', id: 'helio', range: [120, 1500] });
  labels.push({ name: 'Hlavní pás planetek', pos: new THREE.Vector3(0, 0, -2.7), kind: 'region', id: 'belt', range: [3, 60] });
  labels.push({ name: 'Kuiperův pás', pos: new THREE.Vector3(-44, 0, 0), kind: 'region', id: 'kuiper', range: [60, 900] });
  labels.push({ name: 'Oortův oblak', pos: new THREE.Vector3(0, 30000, 0), kind: 'region', id: 'oort', range: [8000, 600000] });

  // --- hvězdná obloha (nekonečně daleko, sleduje kameru) ---
  const sky = new THREE.Group();
  const SKY_R = 1000;
  const byName = new Map();
  const brightPts = staticPoints(BRIGHT_STARS.length, (i) => {
    const [name, ra, dec, mag, bv] = BRIGHT_STARS[i];
    const d = A.radecToScene(ra, dec); byName.set(name, v3(d));
    const c = bvToColor(bv);
    return { p: d.map((x) => x * SKY_R), c: [c.r, c.g, c.b], s: Math.max(2.5, 10 - mag * 1.9), a: Math.min(1.6, 1.25 - mag * 0.2) };
  });
  // slabé hvězdy zhuštěné k rovině Galaxie
  const faint = staticPoints(9000, () => {
    let d;
    if (Math.random() < 0.45) d = galPoint(Math.random() * 2 * Math.PI, gauss() * 0.18).toArray();
    else d = randomDir();
    const mag = 3.2 + Math.pow(Math.random(), 0.5) * 3.4;
    const c = bvToColor(-0.2 + Math.random() * 1.7);
    return { p: d.map((x) => x * SKY_R), c: [c.r, c.g, c.b], s: Math.max(1.6, 7 - mag * 0.9), a: Math.max(0.15, 1.15 - mag * 0.15) };
  });
  // mléčný pás – difuzní záře
  const haze = staticPoints(60000, () => {
    const l = (Math.random() - 0.5) * 2 * Math.PI;
    const centre = Math.exp(-Math.pow(l / 1.2, 2));
    const b = gauss() * (0.07 + centre * 0.1) + (Math.abs(l) < 0.6 ? (Math.random() < 0.35 ? 0.03 : 0) : 0);
    const d = galPoint(l, b).toArray();
    const warm = centre * 0.3;
    return { p: d.map((x) => x * SKY_R), c: [0.65 + warm, 0.7 + warm * 0.5, 0.95 - warm * 0.4], s: 3 + Math.random() * 4, a: 0.05 + centre * 0.09 };
  });
  sky.add(haze, faint, brightPts);
  // souhvězdí
  const segs = [];
  for (const c of CONSTELLATIONS) {
    const centroid = new THREE.Vector3(); let n = 0;
    for (const [a, b] of c.lines) {
      const pa = byName.get(a), pb = byName.get(b);
      if (!pa || !pb) { console.warn('Chybí hvězda', a, b); continue; }
      segs.push(pa.clone().multiplyScalar(SKY_R), pb.clone().multiplyScalar(SKY_R));
      centroid.add(pa).add(pb); n += 2;
    }
    labels.push({ name: c.name, dir: centroid.divideScalar(n).normalize(), kind: 'constellation' });
  }
  const constLines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(segs),
    new THREE.LineBasicMaterial({ color: '#5f86c8', transparent: true, opacity: 0.35, depthWrite: false }));
  sky.add(constLines);
  for (const [name, ra, dec, mag] of BRIGHT_STARS) if (mag < 1.4 || name === 'Polárka') labels.push({ name, dir: byName.get(name), kind: 'skystar' });
  // obloha je v pevné vzdálenosti od kamery; planety ji zakryjí díky testu hloubky
  sky.traverse((o) => { o.frustumCulled = false; });
  scene.add(sky);

  // --- okolní hvězdy (skutečné 3D polohy) ---
  const nearbyGroup = new THREE.Group();
  const nearbyData = NEARBY_STARS.map(([name, ra, dec, ly, spec, color, desc]) => ({
    id: 'star-' + name, name, ly, spec, color, desc, pos: v3(A.radecToScene(ra, dec)).multiplyScalar(ly * A.LY_AU),
  }));
  const nearby = staticPoints(nearbyData.length, (i) => {
    const s = nearbyData[i], c = new THREE.Color(s.color);
    return { p: s.pos.toArray(), c: [c.r, c.g, c.b], s: s.spec.includes('trpaslík') && !s.spec.startsWith('G') ? 7 : 11, a: 1.5 };
  });
  nearbyGroup.add(nearby);
  scene.add(nearbyGroup);
  for (const s of nearbyData) labels.push({ name: s.name, pos: s.pos, kind: 'nearby', id: s.id, range: [0.15 * A.LY_AU, 4000 * A.LY_AU], data: s });

  // --- Mléčná dráha (procedurální příčková spirála, souřadnice v ly) ---
  const galaxy = new THREE.Group();
  const gcPos = gc.clone().multiplyScalar(GALAXY.sunToCenterLy * A.LY_AU);
  galaxy.position.copy(gcPos);
  galaxy.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(gc, gy, ngp));
  galaxy.scale.setScalar(A.LY_AU);
  const pitch = Math.tan(12.5 * A.DEG), thetaSun = Math.PI;
  const arms = [ // [poloměr v azimutu Slunce, váha, jméno]
    [33000, 1.0, 'Rameno Persea'], [23600, 0.55, 'Rameno Střelce–Lodního kýlu'], [16900, 1.0, 'Rameno Štítu–Kentaura'], [12100, 0.55, 'Rameno Pravítka'],
  ];
  const armTheta = (R0, r) => thetaSun + Math.log(r / R0) / pitch;
  const G_N = 160000;
  const gal = staticPoints(G_N, () => {
    const k = Math.random();
    let x, y, z, c, s = 260, a = 0.55;
    if (k < 0.16) { // příčka + výduť; bližší konec příčky leží v kladných galaktických délkách (~27° od spojnice Slunce–střed)
      const along = (Math.random() * 2 - 1) * 15500 * Math.sqrt(Math.random()), across = gauss() * 1800, ang = thetaSun - 27 * A.DEG;
      x = along * Math.cos(ang) - across * Math.sin(ang); y = along * Math.sin(ang) + across * Math.cos(ang); z = gauss() * 1200;
      if (Math.random() < 0.3) { const r = Math.abs(gauss()) * 3000, d = randomDir(); x = d[0] * r; y = d[1] * r; z = d[2] * r * 0.7; }
      c = [1.0, 0.82, 0.55]; s = 300; a = 0.12;
    } else if (k < 0.78) { // ramena – hlavní (Perseus, Štít–Kentaur) začínají na koncích příčky
      let arm; do { arm = arms[(Math.random() * 4) | 0]; } while (Math.random() > arm[1]);
      const r0 = arm[1] === 1 ? 15000 : 11000, r = r0 + Math.pow(Math.random(), 0.8) * (52000 - r0);
      const th = armTheta(arm[0], r) + gauss() * 0.09;
      const rr = r + gauss() * (700 + r * 0.03);
      x = rr * Math.cos(th); y = rr * Math.sin(th); z = gauss() * (250 + r * 0.004);
      const hii = Math.random() < 0.06;
      c = hii ? [1.0, 0.45, 0.65] : [0.65 + Math.random() * 0.2, 0.75 + Math.random() * 0.15, 1.0];
      s = hii ? 200 : 240; a = hii ? 0.9 : 0.5;
    } else if (k < 0.795) { // Orionovo rameno (místní ostruha)
      const th = thetaSun + (Math.random() - 0.5) * 0.6, r = 26500 + (th - thetaSun) * 4000 + gauss() * 900;
      x = r * Math.cos(th); y = r * Math.sin(th); z = gauss() * 300;
      c = [0.7, 0.78, 1.0]; s = 220; a = 0.3;
    } else { // disk
      const r = -Math.log(1 - Math.random() * 0.97) * 12000, th = Math.random() * 2 * Math.PI;
      x = r * Math.cos(th); y = r * Math.sin(th); z = gauss() * 600;
      c = [0.9, 0.85, 0.8]; s = 280; a = 0.25;
    }
    return { p: [x, y, z], c, s: s * A.LY_AU, a: a * (0.25 + Math.random() * 1.1) }; // velikost ve světových jednotkách (AU); různý jas hvězd
  }, true);
  galaxy.add(gal);
  scene.add(galaxy);
  const galLabel = (name, x, y, z = 0) => labels.push({ name, pos: new THREE.Vector3(x, y, z).applyMatrix4(galaxy.matrix.clone().compose(galaxy.position, galaxy.quaternion, galaxy.scale)), kind: 'galaxy', id: 'milkyway', range: [3000 * A.LY_AU, 8e5 * A.LY_AU] });
  galLabel('Sagittarius A* (střed Galaxie)', 0, 0);
  galLabel('Mléčná dráha (naše Galaxie)', 0, 57000);
  labels.at(-1).range = [3e4 * A.LY_AU, 3e7 * A.LY_AU];
  arms.forEach(([R0, , name], k) => {
    const th = thetaSun + 0.9 + k * 0.8, r = R0 * Math.exp(pitch * (th - thetaSun));
    galLabel(name, r * Math.cos(th), r * Math.sin(th));
  });
  galLabel('Orionovo rameno', 27500 * Math.cos(thetaSun + 0.25), 27500 * Math.sin(thetaSun + 0.25));
  labels.push({ name: '☀ Slunce – jsme zde', pos: new THREE.Vector3(), kind: 'galaxy', id: 'sun', range: [2000 * A.LY_AU, 3e6 * A.LY_AU], here: true });

  // --- Magellanova mračna a Andromeda ---
  const deep = new THREE.Group();
  for (const g of DEEP_SKY) {
    const los = v3(A.radecToScene(g.ra, g.dec)).normalize();
    const center = los.clone().multiplyScalar(g.ly * A.LY_AU);
    let basisN;
    if (g.inclination !== undefined) {
      const ncp = v3(A.eqToScene([0, 0, 1]));
      const north = ncp.clone().sub(los.clone().multiplyScalar(ncp.dot(los))).normalize();
      const east = new THREE.Vector3().crossVectors(north, los).normalize();
      const major = north.clone().multiplyScalar(Math.cos(g.pa * A.DEG)).add(east.multiplyScalar(Math.sin(g.pa * A.DEG)));
      const minor = new THREE.Vector3().crossVectors(los, major).normalize();
      basisN = los.clone().multiplyScalar(Math.cos(g.inclination * A.DEG)).add(minor.multiplyScalar(Math.sin(g.inclination * A.DEG))).normalize();
    }
    const n = g.id === 'andromeda' ? 30000 : 5000;
    const u = basisN ? new THREE.Vector3().crossVectors(basisN, los).normalize() : null;
    const w = basisN ? new THREE.Vector3().crossVectors(basisN, u) : null;
    const pts = staticPoints(n, () => {
      const R = g.sizeLy / 2;
      let p;
      if (basisN) {
        const bulge = Math.random() < 0.25;
        const r = bulge ? Math.abs(gauss()) * R * 0.12 : -Math.log(1 - Math.random() * 0.95) * R * 0.3;
        const th = bulge ? Math.random() * 6.283 : Math.random() < 0.6 ? (Math.log(r / 2000 + 1) / 0.35 + (Math.random() < 0.5 ? 0 : Math.PI)) + gauss() * 0.25 : Math.random() * 6.283;
        p = u.clone().multiplyScalar(r * Math.cos(th)).add(w.clone().multiplyScalar(r * Math.sin(th))).add(basisN.clone().multiplyScalar(gauss() * (bulge ? R * 0.08 : R * 0.01)));
        const c = bulge ? [1, 0.85, 0.6] : [0.75, 0.8, 1.0];
        return { p: p.multiplyScalar(A.LY_AU).add(center).toArray(), c, s: (bulge ? 900 : 700) * A.LY_AU, a: 0.5 };
      }
      const d = randomDir(), r = Math.abs(gauss()) * R * 0.5;
      p = new THREE.Vector3(d[0] * r, d[1] * r * 0.6, d[2] * r);
      return { p: p.multiplyScalar(A.LY_AU).add(center).toArray(), c: [0.8, 0.85, 1.0], s: 400 * A.LY_AU, a: 0.5 };
    }, true);
    deep.add(pts);
    labels.push({ name: g.name, pos: center, kind: 'deep', id: g.id, range: [3e4 * A.LY_AU, 1e8 * A.LY_AU], data: g });
  }
  scene.add(deep);

  const ss = THREE.MathUtils.smoothstep;
  function update(d, camera, settings, viewportH, pixelRatio) {
    const camDist = camera.position.length(), camLy = camDist / A.LY_AU;
    const proj = viewportH / (2 * Math.tan((camera.fov * A.DEG) / 2));
    for (const b of Object.values(belts)) {
      b.visible = settings.belts && camDist < 2e4;
      b.material.uniforms.uDays.value = d;
      b.material.uniforms.uScale.value = pixelRatio;
    }
    // body mají pevnou velikost v px – při oddálení se nahustí a sečtou do bílé, proto jas klesá s hustotou
    const dens = (R) => THREE.MathUtils.clamp((2.5 * R) / camDist, 0.1, 1);
    belts.kuiper.material.uniforms.uOpacity.value = 0.6 * ss(camDist, 8, 40) * dens(45);
    belts.main.material.uniforms.uOpacity.value = 0.6 * (1 - ss(camDist, 400, 3000)) * dens(2.7);
    belts.trojans.material.uniforms.uOpacity.value = 0.5 * (1 - ss(camDist, 400, 3000)) * dens(5.2);
    oort.visible = settings.belts;
    oort.material.uniforms.uOpacity.value = ss(camDist, 1500, 15000) * (1 - ss(camLy, 4, 30));
    oort.material.uniforms.uScale.value = pixelRatio;
    helio.visible = settings.helio;
    for (const m of [ts.material, hp.material]) m.uniforms.opacity.value = ss(camDist, 60, 260) * (1 - ss(camDist, 5000, 30000));

    sky.position.copy(camera.position);
    const skyOp = 1 - ss(camLy, 50, 600);
    sky.visible = skyOp > 0.001;
    for (const p of [brightPts, faint, haze]) { p.material.uniforms.uOpacity.value = skyOp; p.material.uniforms.uScale.value = pixelRatio; }
    constLines.visible = settings.constellations;
    constLines.material.opacity = 0.35 * (1 - ss(camLy, 0.5, 3));

    nearby.material.uniforms.uOpacity.value = ss(camLy, 0.05, 0.4) * (1 - ss(camLy, 3000, 15000));
    nearby.material.uniforms.uScale.value = pixelRatio;
    const galOp = ss(camLy, 250, 4000);
    galaxy.visible = galOp > 0.001;
    gal.material.uniforms.uOpacity.value = galOp * 0.07;
    gal.material.uniforms.uProj.value = proj; gal.material.uniforms.uScale.value = pixelRatio;
    deep.visible = galOp > 0.001;
    for (const c of deep.children) { c.material.uniforms.uOpacity.value = galOp * 0.25; c.material.uniforms.uProj.value = proj; c.material.uniforms.uScale.value = pixelRatio; }
  }

  return { update, labels, nearbyData, gcPos, gcDir: gc, ngp };
}
