// Umělé družice Země: skutečné polohy z dráhových dat CelesTraku (SGP4), filtry, 3D modely zblízka.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { json2satrec, sgp4, gstime, eciToEcf } from 'satellite.js';
import * as A from './astro.js';
import { parseCSV, CATEGORIES, categorize, ownerName, LAUNCH_SITES, ecefToLocal, ecefToLatLon, isFresh } from './satdata.js';

// Data bere web ze snímku ve větvi satdata (obnovuje ho automatizace na GitHubu 4× denně);
// CelesTrak přímo jen jako záloha – ten jedné IP vydá stejná data jen jednou za 2 hodiny.
const SNAPSHOT = 'https://raw.githubusercontent.com/MakeWorks-Urbio/3D_space/satdata/';
const CT = 'https://celestrak.org';
const GP_URL = `${CT}/NORAD/elements/gp.php?GROUP=active&FORMAT=csv`;
const SATCAT_URL = `${CT}/satcat/records.php?GROUP=active&FORMAT=csv`;
const GROUP_URLS = { station: 'stations', nav: 'gnss', weather: 'weather', earth: 'resource', science: 'science', geo: 'geo' };
const R_EARTH = 6371; // km – poloměr koule Země v modelu
const AU_M = A.AU_KM * 1000;
const MAX_DAYS = 30; // dráhová data jsou spolehlivá jen pár týdnů od své epochy
const BATCH = 3000; // kolik družic přepočítat za snímek

const MODEL_BASE = 'https://cdn.jsdelivr.net/gh/nasa/NASA-3D-Resources@master/3D%20Models/';
// NORAD číslo -> [model NASA, skutečná největší rozměr v metrech, části modelu ke skrytí]
const NASA_MODELS = {
  25544: ['International Space Station (ISS) (B)', 109, ['isscombine']], // v isscombine jsou zapomenuté pomocné disky 25 m od stanice 20580: ['Hubble Space Telescope (A)', 13.2],
  25867: ['Chandra X-ray Observatory', 19.5], 39084: ['Landsat 8', 10], 49260: ['Landsat 8', 10], 27424: ['Aqua (A)', 16],
  43613: ['Ice, Clouds, and Land Elevation Satellite-2 (ICESat-2) (A)', 7],
  41866: ['Geostationary Operational Environmental Satellites', 20], 43226: ['Geostationary Operational Environmental Satellites', 20],
  51850: ['Geostationary Operational Environmental Satellites', 20], 60133: ['Geostationary Operational Environmental Satellites', 20],
};
const NOTES = {
  25544: 'Mezinárodní vesmírná stanice – největší stavba, jakou kdy lidé ve vesmíru postavili (109 m, 420 t). Trvale obydlená od listopadu 2000, Zemi obletí za 92 minut, tedy 16× denně.',
  48274: 'Čínská vesmírná stanice Tiangong („Nebeský palác“), modul Tchien-che. Dokončená v roce 2022, trvale obsazená tříčlennými posádkami.',
  20580: 'Hubblův vesmírný dalekohled (od 1990). Díky pěti servisním misím raketoplánů pracuje přes 35 let a pořídil přes 1,5 milionu pozorování.',
  25867: 'Rentgenová observatoř Chandra (1999) na protáhlé dráze sahající do třetiny vzdálenosti k Měsíci.',
  39084: 'Landsat 8 snímkuje celý povrch Země každých 16 dní – pokračování nejdelší řady družicových snímků Země (od roku 1972).',
  49260: 'Landsat 9 (2021) spolu s Landsatem 8 snímkuje celou Zemi každých 8 dní.',
  27424: 'Aqua (NASA, 2002) sleduje koloběh vody: oceány, srážky, led a vlhkost atmosféry.',
  43613: 'ICESat-2 laserem měří výšku ledovců a mořského ledu s přesností na centimetry.',
  41866: 'GOES-16 – americká meteorologická družice na geostacionární dráze 35 786 km nad rovníkem.',
};
const CAT_DESC = {
  station: 'Modul nebo součást vesmírné stanice.', crew: 'Kosmická loď u vesmírné stanice nebo na cestě k ní.',
  nav: 'Družice globálního navigačního systému; podle jejích signálů určuje polohu i tvůj telefon.', weather: 'Meteorologická družice sledující počasí a klima.',
  earth: 'Družice pro pozorování Země (snímkování povrchu, oceánů, ledu nebo atmosféry).', science: 'Vědecká družice nebo kosmický dalekohled.',
  geo: 'Komunikační družice na geostacionární dráze – z povrchu Země se zdá nehybná.', starlink: 'Družice internetové konstelace Starlink firmy SpaceX.',
  oneweb: 'Družice internetové konstelace OneWeb (Eutelsat).', kuiper: 'Družice internetové konstelace Kuiper firmy Amazon.', other: 'Umělá družice Země.',
};
export const ISS_NORAD = 25544, TIANGONG_NORAD = 48274, HUBBLE_NORAD = 20580;

// --- načítání s mezipamětí prohlížeče (CelesTrak stejná data jedné adrese vydá jen jednou za 2 hodiny) ---
async function getCSV(file, fallbackUrl) {
  const key = SNAPSHOT + file;
  const cache = await caches.open('sol-sat-v2').catch(() => null);
  const hit = cache && await cache.match(key);
  const ts = hit ? +hit.headers.get('x-fetched') : NaN;
  if (hit && isFresh(ts, Date.now())) return hit.text();
  for (const url of [key, fallbackUrl]) {
    try {
      const r = await fetch(url);
      const t = await r.text();
      if (r.ok && t.startsWith('OBJECT_NAME')) {
        await cache?.put(key, new Response(t, { headers: { 'x-fetched': String(Date.now()) } }));
        return t;
      }
    } catch { /* zkusíme další zdroj, nakonec starší kopii */ }
  }
  if (hit) return hit.text();
  throw new Error('Data družic se nepodařilo načíst');
}

// --- zjednodušené 3D modely podle typu ---
const MAT = {
  foil: new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 0.8, roughness: 0.35 }),
  white: new THREE.MeshStandardMaterial({ color: '#e4e6ea', metalness: 0.2, roughness: 0.6 }),
  panel: new THREE.MeshStandardMaterial({ color: '#1b2c66', metalness: 0.5, roughness: 0.35, side: THREE.DoubleSide }),
  dark: new THREE.MeshStandardMaterial({ color: '#555a60', metalness: 0.6, roughness: 0.5 }),
};
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const cyl = (r, l, m, r2 = r) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, l, 24), m); c.rotation.z = Math.PI / 2; return c; };
function genericModel(kind) {
  const g = new THREE.Group();
  if (kind === 'station') { // jádro s moduly a čtyřmi křídly panelů (≈ Tiangong)
    g.add(cyl(2.1, 17, MAT.white));
    const cross = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 14, 24), MAT.white); cross.rotation.x = Math.PI / 2; g.add(cross);
    for (const s of [-1, 1]) { const p = box(2.2, 0.1, 27, MAT.panel); p.position.set(s * 6, 0, 0); g.add(p); }
    const n = box(30, 0.1, 3, MAT.panel); n.position.set(0, 0, 8); g.add(n);
  } else if (kind === 'crew') { // kabina + servisní modul + panely
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2, 3, 24), MAT.white); cap.rotation.z = -Math.PI / 2; cap.position.x = 2.5; g.add(cap);
    const tr = cyl(2, 3.5, MAT.dark); tr.position.x = -0.8; g.add(tr);
    for (const s of [-1, 1]) { const p = box(1.6, 0.06, 4, MAT.panel); p.position.set(-0.8, 0, s * 4); g.add(p); }
  } else if (kind === 'flat') { // plochá družice konstelace s jedním panelem
    g.add(box(3, 0.3, 1.4, MAT.dark));
    const p = box(0.06, 2.6, 8, MAT.panel); p.position.set(0, 0, 4.7); p.rotation.set(0, 0, Math.PI / 2); g.add(p);
  } else { // obecná družice: tělo, dvě křídla, anténa
    g.add(box(2, 2, 2.4, MAT.foil));
    for (const s of [-1, 1]) { const p = box(1.8, 0.05, 4.5, MAT.panel); p.position.set(0, 0, s * 3.5); g.add(p); }
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.9, 24, 8, 0, Math.PI * 2, 0, 0.9), MAT.white); d.position.set(1.4, 0, 0); d.rotation.z = -Math.PI / 2; g.add(d);
  }
  return g;
}
const genericKind = (cat) => (cat === 'station' ? 'station' : cat === 'crew' ? 'crew' : ['starlink', 'oneweb', 'kuiper'].includes(cat) ? 'flat' : 'sat');
const genericSize = { station: 55, crew: 10, flat: 10, sat: 8 };

function fitModel(obj, sizeM) {
  const bb = new THREE.Box3().setFromObject(obj), s = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
  const k = sizeM / Math.max(s.x, s.y, s.z);
  const wrap = new THREE.Group();
  obj.position.sub(c); wrap.add(obj); wrap.scale.setScalar(k);
  return wrap;
}

export function createSatellites({ earth, onStatus }) {
  const recs = [];
  const byNorad = new Map();
  const cats = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.on]));
  const catColor = Object.fromEntries(CATEGORIES.map((c) => [c.id, new THREE.Color(c.color)]));
  let owner = '', enabled = false, showOrbit = true, loaded = false, dataTs = NaN;
  let visible = [], cursor = 0;

  // body družic žijí v souřadnicích Země (otáčí se s ní), jednotka = poloměr Země
  const group = new THREE.Group();
  earth.scaled.add(group);
  let positions = new Float32Array(0), colors = new Float32Array(0);
  const geo = new THREE.BufferGeometry();
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 3.5, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
  points.frustumCulled = false;
  group.add(points);
  const orbitLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffcf6e', transparent: true, opacity: 0.7 }));
  orbitLine.frustumCulled = false; orbitLine.visible = false;
  group.add(orbitLine);

  // --- výpočet polohy jedné družice: lokální souřadnice v poloměrech Země ---
  const jdOf = (ms) => ms / 86400000 + 2440587.5;
  function localAt(rec, jd, gmst, out) {
    const pv = sgp4(rec.satrec, (jd - rec.satrec.jdsatepoch) * 1440);
    if (!pv || !pv.position || !Number.isFinite(pv.position.x)) return null;
    const e = eciToEcf(pv.position, gmst);
    const l = ecefToLocal(e.x, e.y, e.z);
    return out.set(l[0] / R_EARTH, l[1] / R_EARTH, l[2] / R_EARTH);
  }

  async function load() {
    onStatus?.('Načítám dráhová data družic…');
    const [gp, satcat, ...groupTexts] = await Promise.all([
      getCSV('gp.csv', GP_URL), getCSV('satcat.csv', SATCAT_URL).catch(() => null),
      ...Object.values(GROUP_URLS).map((g) => getCSV(`${g}.csv`, `${CT}/NORAD/elements/gp.php?GROUP=${g}&FORMAT=csv`).catch(() => null)),
    ]);
    const groups = {};
    Object.keys(GROUP_URLS).forEach((id, i) => { groups[id] = new Set(groupTexts[i] ? parseCSV(groupTexts[i]).map((r) => +r.NORAD_CAT_ID) : []); });
    const cat = new Map(satcat ? parseCSV(satcat).map((r) => [+r.NORAD_CAT_ID, r]) : []);
    for (const r of parseCSV(gp)) {
      dataTs = Math.max(dataTs || 0, Date.parse(`${r.EPOCH}Z`) || 0); // stáří dat = od nejnovějšího měření dráhy
      let satrec;
      try { satrec = json2satrec(r); } catch { continue; }
      const norad = +r.NORAD_CAT_ID, sc = cat.get(norad) || {};
      const rec = { norad, name: r.OBJECT_NAME, gp: r, sc, satrec, cat: categorize(r.OBJECT_NAME, norad, groups), owner: sc.OWNER || '', ent: null };
      recs.push(rec); byNorad.set(norad, rec);
    }
    loaded = true;
    rebuild();
    return recs.length;
  }

  function rebuild() {
    visible = recs.filter((r) => cats[r.cat] && (!owner || r.owner === owner));
    positions = new Float32Array(visible.length * 3).fill(NaN);
    colors = new Float32Array(visible.length * 3);
    visible.forEach((r, i) => { const c = catColor[r.cat]; colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b; });
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    cursor = 0;
    fullPass = true;
  }
  let fullPass = true;

  // --- entita pro výběr (kamera, info panel) ---
  function entity(rec) {
    if (rec.ent) return rec.ent;
    const model = NASA_MODELS[rec.norad];
    const sizeM = model ? model[1] : genericSize[genericKind(rec.cat)];
    const gp = rec.gp, sc = rec.sc, n = +gp.MEAN_MOTION;
    const ent = rec.ent = {
      id: `sat-${rec.norad}`, name: rec.name, kind: 'sat', rec, sizeM,
      color: CATEGORIES.find((c) => c.id === rec.cat).color,
      pos: new THREE.Vector3(), radius: (sizeM / 2) / AU_M, focusDist: (sizeM * 2.8) / AU_M,
      local: new THREE.Vector3(), lat: 0, lon: 0, altKm: 0, speed: 0,
    };
    const launch = sc.LAUNCH_DATE ? new Date(sc.LAUNCH_DATE).toLocaleDateString('cs-CZ') : '–';
    ent.info = {
      type: `${CATEGORIES.find((c) => c.id === rec.cat).name} · ${ownerName(rec.owner)}`,
      facts: [
        ['NORAD ID', String(rec.norad)], ['Mezinárodní označení', gp.OBJECT_ID || '–'], ['Vypuštěna', launch],
        ['Místo startu', LAUNCH_SITES[sc.LAUNCH_SITE] || sc.LAUNCH_SITE || '–'], ['Oběžná doba', `${(1440 / n).toFixed(1)} min`],
        ['Perigeum / apogeum', sc.PERIGEE ? `${sc.PERIGEE} / ${sc.APOGEE} km` : '–'], ['Sklon dráhy', `${(+gp.INCLINATION).toFixed(1)}°`],
      ],
      desc: NOTES[rec.norad] || CAT_DESC[rec.cat],
      live: () => [
        ['Výška nad Zemí', `${Math.round(ent.altKm).toLocaleString('cs-CZ')} km`],
        ['Rychlost', `${ent.speed.toFixed(2).replace('.', ',')} km/s`],
        ['Právě nad místem', `${Math.abs(ent.lat).toFixed(1)}° ${ent.lat >= 0 ? 's' : 'j'}. š., ${Math.abs(ent.lon).toFixed(1)}° ${ent.lon >= 0 ? 'v' : 'z'}. d.`],
        ['Stáří dráhových dat', `${((Date.now() - Date.parse(`${gp.EPOCH}Z`)) / 3600e3).toFixed(0)} h`],
      ],
    };
    return ent;
  }

  const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
  // přesná poloha vybraných/popsaných družic v každém snímku
  function track(ent, jd, gmst) {
    const pv = sgp4(ent.rec.satrec, (jd - ent.rec.satrec.jdsatepoch) * 1440);
    if (!pv || !pv.position || !Number.isFinite(pv.position.x)) { ent.valid = false; return; }
    ent.valid = true;
    const e = eciToEcf(pv.position, gmst);
    const l = ecefToLocal(e.x, e.y, e.z);
    ent.local.set(l[0] / R_EARTH, l[1] / R_EARTH, l[2] / R_EARTH);
    ent.pos.copy(group.localToWorld(tmpV.copy(ent.local)));
    const r = Math.hypot(e.x, e.y, e.z);
    ent.altKm = r - R_EARTH;
    [ent.lat, ent.lon] = ecefToLatLon(e.x, e.y, e.z);
    const v = pv.velocity; ent.speed = Math.hypot(v.x, v.y, v.z);
  }

  let orbitFor = null, orbitTimer = 0;
  function updateOrbit(ent, jd, gmst) {
    const n = +ent.rec.gp.MEAN_MOTION, P = 1440 / n, N = 240, pts = [];
    for (let i = 0; i <= N; i++) {
      const pv = sgp4(ent.rec.satrec, (jd - ent.rec.satrec.jdsatepoch) * 1440 + (i / N) * P);
      if (!pv || !pv.position) continue;
      const e = eciToEcf(pv.position, gmst); // dráha v inerciálním prostoru, natočená k aktuální poloze Země
      const l = ecefToLocal(e.x, e.y, e.z);
      pts.push(new THREE.Vector3(l[0] / R_EARTH, l[1] / R_EARTH, l[2] / R_EARTH));
    }
    orbitLine.geometry.dispose();
    orbitLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    orbitLine.material.color.set(ent.color);
    orbitFor = ent;
  }

  let timeOk = true;
  function update(simMs, camera, selected, tracked, dt) {
    group.rotation.y = earth.mesh.rotation.y;
    timeOk = Math.abs(simMs - Date.now()) < MAX_DAYS * 86400e3;
    const camE = camera.position.distanceTo(earth.pos) / earth.displayR;
    const show = loaded && enabled && timeOk && camE < 700;
    group.visible = show;
    if (!loaded) return;
    earth.group.updateMatrixWorld(true);
    const jd = jdOf(simMs), gmst = gstime(jd);
    // vybrané a popsané družice počítat vždy (kamera k nim může letět z dálky)
    for (const e of tracked) track(e, jd, gmst);
    const sel = selected?.kind === 'sat' ? selected : null;
    if (sel) track(sel, jd, gmst);
    if (!show) { orbitLine.visible = false; return; }
    // hromadný přepočet po dávkách (při prvním průchodu vše najednou)
    const n = visible.length, count = fullPass ? n : Math.min(BATCH, n);
    for (let k = 0; k < count; k++) {
      const i = cursor; cursor = (cursor + 1) % Math.max(n, 1);
      const p = localAt(visible[i], jd, gmst, tmpV2);
      if (p) { positions[i * 3] = p.x; positions[i * 3 + 1] = p.y; positions[i * 3 + 2] = p.z; } else positions[i * 3] = positions[i * 3 + 1] = positions[i * 3 + 2] = NaN;
    }
    fullPass = false;
    if (n) geo.attributes.position.needsUpdate = true;
    orbitLine.visible = !!sel && showOrbit;
    orbitTimer -= dt;
    if (sel && showOrbit && (orbitFor !== sel || orbitTimer <= 0)) { updateOrbit(sel, jd, gmst); orbitTimer = 0.5; }
  }

  // klik do scény: nejbližší viditelná družice do 10 px
  function pick(x, y, W, H, camera) {
    if (!group.visible) return null;
    group.updateMatrixWorld(true);
    let best = null, bd = 100;
    const m = group.matrixWorld;
    for (let i = 0; i < visible.length; i++) {
      if (Number.isNaN(positions[i * 3])) continue;
      tmpV.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]).applyMatrix4(m);
      const dEarth = tmpV.distanceTo(earth.pos), dCam = tmpV.distanceTo(camera.position);
      tmpV.project(camera);
      if (tmpV.z > 1) continue;
      const sx = (tmpV.x + 1) / 2 * W, sy = (1 - tmpV.y) / 2 * H, d2 = (sx - x) ** 2 + (sy - y) ** 2;
      if (d2 >= bd) continue;
      // nebrat družice schované za Zemí
      const camEarth = camera.position.distanceTo(earth.pos);
      if (dCam > camEarth && dEarth < earth.displayR * 1.2) continue;
      bd = d2; best = visible[i];
    }
    return best ? entity(best) : null;
  }

  // --- 3D model vybrané družice: kreslí se zvlášť s vlastní kamerou v metrech (kvůli přesnosti hloubky) ---
  const mScene = new THREE.Scene();
  const mCam = new THREE.PerspectiveCamera(45, 1, 0.05, 2e5);
  const sunLight = new THREE.DirectionalLight('#ffffff', 3.2);
  mScene.add(sunLight, sunLight.target, new THREE.AmbientLight('#5a6a88', 0.5), new THREE.HemisphereLight('#9cc2ff', '#000000', 0.35));
  const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/'));
  const modelCache = new Map();
  let shownModel = null;
  function modelFor(ent) {
    const key = NASA_MODELS[ent.rec.norad]?.[0] || genericKind(ent.rec.cat);
    if (modelCache.has(key)) return modelCache.get(key);
    const holder = new THREE.Group();
    modelCache.set(key, holder);
    const nasa = NASA_MODELS[ent.rec.norad];
    const generic = () => { holder.clear(); holder.add(fitModel(genericModel(genericKind(ent.rec.cat)), 1)); };
    if (nasa) {
      generic(); // dočasně, než se model NASA načte
      loader.load(`${MODEL_BASE}${encodeURIComponent(nasa[0])}/${encodeURIComponent(nasa[0])}.glb`, (g) => {
        // skrýt jen sítě přímo ve zmíněné skupině (pod ní mohou být i skutečné části)
        for (const name of nasa[2] || []) g.scene.getObjectByName(name)?.children.filter((o) => o.isMesh).forEach((o) => o.removeFromParent());
        holder.clear(); holder.add(fitModel(g.scene, 1));
      }, undefined, (err) => console.warn('Model NASA se nenačetl:', err));
    } else generic();
    return holder;
  }

  function renderModel(renderer, camera, sel) {
    if (!sel || sel.kind !== 'sat' || !group.visible || !sel.valid) { if (shownModel) { mScene.remove(shownModel); shownModel = null; } return; }
    const relM = tmpV.copy(sel.pos).sub(camera.position).multiplyScalar(AU_M);
    if (relM.length() > sel.sizeM * 3000) { if (shownModel) { mScene.remove(shownModel); shownModel = null; } return; }
    const m = modelFor(sel);
    if (shownModel !== m) { if (shownModel) mScene.remove(shownModel); mScene.add(m); shownModel = m; }
    m.scale.setScalar(sel.sizeM);
    m.position.copy(relM);
    // orientace: osa x ve směru letu, y od Země
    const rel = tmpV2.copy(sel.pos).sub(earth.pos); // vůči Zemi (bez jejího pohybu kolem Slunce)
    const up = rel.clone().normalize();
    const fwd = sel._fwd || (sel._fwd = new THREE.Vector3());
    if (sel._prev) fwd.copy(rel).sub(sel._prev);
    sel._prev = (sel._prev || new THREE.Vector3()).copy(rel);
    if (fwd.lengthSq() > 0) {
      const f = fwd.clone().sub(up.clone().multiplyScalar(fwd.dot(up))).normalize();
      if (f.lengthSq() > 0.5) m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, up, new THREE.Vector3().crossVectors(f, up)));
    }
    sunLight.position.copy(m.position).add(tmpV2.copy(sel.pos).negate().normalize().multiplyScalar(1000));
    sunLight.target.position.copy(m.position);
    mCam.fov = camera.fov; mCam.aspect = camera.aspect; mCam.updateProjectionMatrix();
    mCam.position.set(0, 0, 0); mCam.quaternion.copy(camera.quaternion); mCam.updateMatrixWorld();
    const ac = renderer.autoClear;
    renderer.autoClear = false; renderer.clearDepth();
    renderer.render(mScene, mCam);
    renderer.autoClear = ac;
  }

  const counts = () => {
    const c = {}; for (const r of recs) c[r.cat] = (c[r.cat] || 0) + 1; return c;
  };
  const owners = () => {
    const c = {}; for (const r of recs) if (r.owner) c[r.owner] = (c[r.owner] || 0) + 1;
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  };

  return {
    load, update, pick, renderModel, entity,
    get: (norad) => (byNorad.has(norad) ? entity(byNorad.get(norad)) : null),
    search: (q, max = 8) => { q = q.trim().toUpperCase(); return q ? recs.filter((r) => r.name.includes(q) || String(r.norad) === q).slice(0, max).map(entity) : []; },
    setCategory: (id, on) => { cats[id] = on; if (loaded) rebuild(); },
    setOwner: (code) => { owner = code; if (loaded) rebuild(); },
    setEnabled: (on) => { enabled = on; },
    setOrbit: (on) => { showOrbit = on; },
    isShown: (ent) => group.visible && ent.valid && cats[ent.rec.cat] && (!owner || ent.rec.owner === owner),
    counts, owners,
    get visibleCount() { return visible.length; },
    get dataAgeH() { return (Date.now() - dataTs) / 3600e3; },
    get timeOk() { return timeOk; },
    get loaded() { return loaded; },
  };
}
