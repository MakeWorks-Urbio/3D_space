import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as A from './astro.js';
import { createSolarSystem } from './solar.js';
import { createEnvironment } from './environment.js';
import { buildTree, createInfoPanel, fmtDist, fmtLight, fmtNum } from './ui.js';
import { REGIONS } from './data/bodies.js';
import { MILKY_WAY_INFO, DEEP_SKY } from './data/stars.js';
import { createSatellites, ISS_NORAD, TIANGONG_NORAD, HUBBLE_NORAD } from './satellites.js';
import { CATEGORIES, ownerName } from './satdata.js';
import { SPACEPORTS } from './data/spaceports.js';

const $ = (id) => document.getElementById(id);

// --- renderer, scéna, kamera ---
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 1e-10, 1e14);
camera.position.set(0, 2, 4);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.zoomSpeed = 2.2; controls.rotateSpeed = 0.6;
controls.maxDistance = 5e11;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const BLOOM = 0.45;
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), BLOOM, 0.4, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const solar = createSolarSystem(scene);
const env = createEnvironment(scene);

// --- stav ---
const state = {
  simMs: Date.now(), speed: 1, dir: 1, paused: false, exT: 0,
  settings: { orbits: true, labels: true, belts: true, helio: true, constellations: true, pois: true, exaggerate: false, bloom: true },
};
const earth = solar.bodies.get('earth'), sun = solar.sun;
const sats = createSatellites({ earth, onStatus: (t) => { $('sat-status').textContent = t; } });

// --- entity mimo sluneční soustavu (hvězdy, galaxie, oblasti) ---
const extra = new Map();
const addExtra = (e) => { extra.set(e.id, e); return e; };
for (const s of env.nearbyData) {
  addExtra({ id: s.id, name: s.name, kind: 'nearby', color: s.color, pos: s.pos, focusDist: 1.5 * A.LY_AU, radius: 0.001 * A.LY_AU,
    info: { type: `Hvězda · ${s.spec}`, desc: s.desc, facts: [['Vzdálenost', `${fmtNum(s.ly, 2)} světelných let`], ['Spektrální typ', s.spec]], live: () => [['Světlo k nám letí', `${fmtNum(s.ly, 2)} let`], ['Voyager 1 by sem letěl', `${fmtNum((s.ly * A.LY_AU) / 3.57 / 1000)} tisíc let`]] } });
}
const mw = addExtra({ id: 'milkyway', name: MILKY_WAY_INFO.name, kind: 'galaxy', color: '#c9d6ff', pos: env.gcPos, focusDist: 1.4e5 * A.LY_AU, radius: 1000 * A.LY_AU,
  viewDir: env.ngp.clone().multiplyScalar(0.85).add(env.gcDir.clone().multiplyScalar(-0.5)).normalize(),
  info: { type: 'Galaxie (příčková spirála SBbc)', desc: MILKY_WAY_INFO.desc, facts: MILKY_WAY_INFO.facts, live: () => [['Vzdálenost středu', '26 000 světelných let']] } });
for (const g of DEEP_SKY) {
  const lbl = env.labels.find((l) => l.id === g.id);
  addExtra({ id: g.id, name: g.name, kind: 'deep', color: g.color, pos: lbl.pos, focusDist: g.sizeLy * 2.5 * A.LY_AU, radius: 100 * A.LY_AU,
    info: { type: 'Galaxie', desc: g.desc, facts: [['Vzdálenost', fmtDist(g.ly * A.LY_AU)], ['Průměr', `≈ ${fmtNum(g.sizeLy)} ly`]] } });
}
const regionFocus = { belt: 7, trojans: 16, kuiper: 150, oort: 3.5e5, helio: 700 };
for (const [id, r] of Object.entries(REGIONS)) {
  addExtra({ id, name: r.name, kind: 'region', color: '#8fa4c8', pos: new THREE.Vector3(), focusDist: regionFocus[id], radius: 0.01, info: { type: 'Oblast sluneční soustavy', desc: r.desc } });
}

const kindLabel = { planet: 'Planeta', dwarf: 'Trpasličí planeta', moon: 'Měsíc', comet: 'Kometa', probe: 'Kosmická sonda', sun: 'Hvězda' };

function bodyInfo(b) {
  const d = b.data;
  const live = () => {
    const rows = [];
    if (b.kind !== 'sun') {
      rows.push(['Vzdálenost od Slunce', fmtDist(b.pos.length())]);
      rows.push(['Světlo ze Slunce letí', fmtLight(b.pos.length())]);
    }
    if (b !== earth && b.kind !== 'sun') rows.push(['Vzdálenost od Země', fmtDist(b.pos.distanceTo(earth.pos))]);
    if (b.kind === 'sun') rows.push(['Vzdálenost od Země', fmtDist(earth.pos.length())]);
    if (b.kind === 'moon') {
      const km = b.data.special ? A.len(A.moonGeocentric(A.daysSinceJ2000(state.simMs))) : b.data.a;
      rows.push([`Vzdálenost od: ${b.parent.name}`, fmtDist(km / A.AU_KM)]);
    }
    if (b.kind === 'probe' && !b.active) rows.push(['Pozor', 'Model sondy platí až od roku ' + d.from]);
    if (b === earth) rows.push(['Den a noc', 'odpovídají skutečnosti']);
    return rows;
  };
  const facts = d.facts || (d.r ? [['Poloměr', `${fmtNum(d.r, d.r < 100 ? 1 : 0)} km`], ['Vzdálenost od planety', `${fmtNum(d.a)} km`], ['Oběžná doba', `${fmtNum(Math.abs(d.P), 2)} dne${d.P < 0 ? ' (retrográdně)' : ''}`]] : []);
  return {
    type: d.type || (b.kind === 'moon' ? `Měsíc – ${b.parent.name}` : kindLabel[b.kind]),
    facts, desc: d.desc || `Měsíc planety ${b.parent?.name}.`, pois: b.pois, live, jumpTo: d.jumpTo,
    moons: b.children.filter((c) => c.kind === 'moon'),
  };
}

// --- výběr a přelet kamery ---
let selected = null;
let fly = null;
const entPos = (e) => e.pos;
const entRadius = (e) => (e.displayR !== undefined ? e.displayR : e.radius);

function focusDist(e) {
  if (e.focusDist) return e.focusDist;
  if (e.kind === 'probe') return 0.002;
  if (e.kind === 'comet') return 0.05;
  if (e.kind === 'sun') return e.displayR * 7;
  return Math.max(e.displayR * 4.5, 1e-7);
}

function select(e, { doFly = true, dist, dir } = {}) {
  if (!e) return;
  selected = e;
  info.show(e, e.info || bodyInfo(e));
  afterSelect(e);
  tree.highlight(e.id);
  rebuildPoiLabels();
  if (doFly) startFly(e, dist ?? focusDist(e), dir || e.viewDir);
}

function deselect() { selected = null; info.hide(); tree.highlight(null); planetBar.highlight(null); rebuildPoiLabels(); }

function startFly(e, dist, dir) {
  dist *= Math.max(1, 0.8 / camera.aspect); // na výšku (mobil) oddálit, aby se těleso vešlo i na šířku
  const fromDist = camera.position.distanceTo(controls.target);
  fly = {
    t: 0, ent: e, fromTarget: controls.target.clone(), fromDist, toDist: dist,
    fromDir: camera.position.clone().sub(controls.target).normalize(),
    toDir: dir ? dir.clone().normalize() : null,
  };
  const travel = controls.target.distanceTo(entPos(e));
  fly.bump = Math.log(Math.max(1, travel / Math.max(fromDist, dist))) * 0.6;
  fly.dur = THREE.MathUtils.clamp(1.4 + Math.abs(Math.log10(dist / fromDist)) * 0.18 + fly.bump * 0.15, 1.4, 4.5);
  controls.enabled = false;
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function updateCamera(dt) {
  if (fly) {
    fly.t = Math.min(1, fly.t + dt / fly.dur);
    const e = ease(fly.t);
    const target = fly.fromTarget.clone().lerp(entPos(fly.ent), e);
    const dist = Math.exp(Math.log(fly.fromDist) + (Math.log(fly.toDist) - Math.log(fly.fromDist)) * e + fly.bump * Math.sin(Math.PI * e));
    const dir = fly.toDir ? fly.fromDir.clone().lerp(fly.toDir, e).normalize() : fly.fromDir;
    controls.target.copy(target);
    camera.position.copy(target).addScaledVector(dir, dist);
    if (fly.t >= 1) { fly = null; controls.enabled = true; }
  } else if (selected) {
    const delta = entPos(selected).clone().sub(controls.target);
    controls.target.add(delta); camera.position.add(delta);
  }
  controls.minDistance = selected ? Math.max(entRadius(selected) * 1.08, 1e-9) : 1e-6;
  if (!fly && Math.abs(zoomLeft) > 1e-3) { // plynulý krok tlačítek + / −
    const s = zoomLeft * Math.min(1, dt * 10); zoomLeft -= s;
    const off = camera.position.clone().sub(controls.target);
    off.setLength(THREE.MathUtils.clamp(off.length() * Math.exp(s), controls.minDistance, controls.maxDistance));
    camera.position.copy(controls.target).add(off);
  }
  controls.update();
  camera.updateMatrixWorld();
}

// --- tlačítka + / −: zoom po velkých krocích ---
let zoomLeft = 0; // zbývající logaritmus změny vzdálenosti
const ZOOM_STEP = 4;
$('zoom-in').onclick = () => { zoomLeft -= Math.log(ZOOM_STEP); };
$('zoom-out').onclick = () => { zoomLeft += Math.log(ZOOM_STEP); };

// --- přednastavené pohledy ---
const tiltDir = new THREE.Vector3(0, 0.55, 1).normalize();
const PRESETS = {
  inner: [sun, 5.5], outer: [sun, 85], kuiper: [sun, 190], helio: [sun, 900], oort: [sun, 4e5],
  stars: [sun, 38 * A.LY_AU], galaxy: [mw, 1.5e5 * A.LY_AU], local: [mw, 7e6 * A.LY_AU],
};
document.querySelectorAll('[data-preset]').forEach((b) => {
  b.onclick = () => {
    const [ent, dist] = PRESETS[b.dataset.preset];
    select(ent, { dist, dir: ent === mw ? mw.viewDir : tiltDir });
  };
});

// --- UI ---
const planets = solar.list.filter((b) => b.kind === 'planet');
const groups = [
  { title: 'Hvězda', items: [sun] },
  { title: 'Planety', items: planets },
  { title: 'Trpasličí planety', items: solar.list.filter((b) => b.kind === 'dwarf') },
  { title: 'Komety', items: solar.list.filter((b) => b.kind === 'comet') },
  { title: 'Kosmické sondy', items: solar.list.filter((b) => b.kind === 'probe') },
  { title: 'Oblasti', items: [...extra.values()].filter((e) => e.kind === 'region') },
  { title: 'Okolní hvězdy', items: [...extra.values()].filter((e) => e.kind === 'nearby') },
  { title: 'Galaxie', items: [mw, ...[...extra.values()].filter((e) => e.kind === 'deep')] },
];
const tree = buildTree(groups, (e) => select(e));
const info = createInfoPanel({
  onFly: (e) => startFly(e, focusDist(e), e.viewDir),
  onPick: (e) => select(e),
  onPoi: (e, poi) => flyToPoi(e, poi),
  onJump: (iso) => { state.simMs = Date.parse(iso); },
  onClose: deselect,
});

const poiLocal = (p) => new THREE.Vector3(...A.latLonToLocal(p.lat, p.lon));
function poiWorld(b, p, out = new THREE.Vector3()) {
  if (p.ringKm !== undefined) {
    // bod na prstenci natočený ke kameře
    const loc = camera.position.clone().sub(b.pos).applyQuaternion(b.tilt.quaternion.clone().invert());
    loc.y = 0; loc.normalize().multiplyScalar(p.ringKm / b.data.radiusKm);
    return out.copy(loc).applyQuaternion(b.tilt.quaternion).multiplyScalar(b.displayR).add(b.pos);
  }
  b.mesh.updateMatrixWorld();
  const l = poiLocal(p);
  l.multiply(b.mesh.scale);
  return out.copy(l).applyQuaternion(b.mesh.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(b.displayR).add(b.pos);
}

function flyToPoi(b, p) {
  const w = poiWorld(b, p);
  const dir = w.clone().sub(b.pos).normalize();
  if (p.ringKm !== undefined) dir.add(new THREE.Vector3(0, 1, 0).applyQuaternion(b.tilt.quaternion).multiplyScalar(0.8)).normalize();
  selected = b;
  startFly(b, b.displayR * (p.ringKm ? 4 : 2.2), dir);
}

// --- popisky ---
const labelLayer = $('labels');
const labels = [];
function addLabel({ text, kind, color, ent, getPos, here, poi }) {
  const el = document.createElement('div');
  el.className = `lbl ${kind}${here ? ' here' : ''}`;
  el.innerHTML = `<span class="dot"></span><span class="txt"></span>`;
  el.querySelector('.txt').textContent = text;
  if (color) { el.querySelector('.dot').style.background = color; el.querySelector('.dot').style.color = color; }
  el.style.display = 'none';
  const item = { el, kind, ent, getPos, shown: false, poi };
  el.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (poi) { const i = selected.pois.indexOf(poi); info.selectPoi(i, true); } else if (ent) select(ent);
  });
  labelLayer.appendChild(el);
  labels.push(item);
  return item;
}
for (const b of solar.list) addLabel({ text: b.name, kind: b.kind, color: b.color, ent: b, getPos: () => b.pos });
for (const l of env.labels) {
  const ent = l.id ? (l.id === 'sun' ? sun : extra.get(l.id)) : null;
  addLabel({ text: l.name, kind: l.kind, ent, getPos: l.dir ? () => tmp2.copy(camera.position).add(l.dir) : () => l.pos, here: l.here });
  labels[labels.length - 1].range = l.range;
}
let poiLabels = [];
function rebuildPoiLabels() {
  for (const p of poiLabels) { p.el.remove(); labels.splice(labels.indexOf(p), 1); }
  poiLabels = [];
  if (!selected || !selected.pois?.length || !selected.mesh) return;
  const b = selected;
  for (const p of b.pois) poiLabels.push(addLabel({ text: p.name, kind: 'poi', poi: p, ent: b, getPos: () => poiWorld(b, p, p._w || (p._w = new THREE.Vector3())) }));
}

const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
let texBudget = 0;

function setLabel(item, x, y, big, pxR) {
  const el = item.el;
  if (!item.shown) { el.style.display = ''; item.shown = true; }
  el.classList.toggle('big', big);
  el.classList.toggle('sel', item.ent === selected && !item.poi);
  el.style.transform = big ? `translate(${x}px,${y - pxR - 6}px) translate(-50%,-100%)` : `translate(${x - 4}px,${y - 7}px)`;
}
function hideLabel(item) { if (item.shown) { item.el.style.display = 'none'; item.shown = false; } }

function project(pos, W, H) {
  tmp.copy(pos).project(camera);
  if (tmp.z > 1 || tmp.z < -1) return null;
  return [(tmp.x + 1) / 2 * W, (1 - tmp.y) / 2 * H];
}

// popisek vzdáleného objektu zakrytý diskem velkého tělesa v popředí
function behindDisk(p, scr, self = null) {
  for (const b of solar.list) {
    if (b.pxR < 20 || b === self) continue;
    if (self && camera.position.distanceTo(self.pos) < camera.position.distanceTo(b.pos)) continue;
    const c = scr.get(b);
    if (c && Math.hypot(p[0] - c[0], p[1] - c[1]) < b.pxR) return true;
  }
  return false;
}

function updateLabelsAndVisibility(W, H) {
  const projScale = H / (2 * Math.tan((camera.fov * A.DEG) / 2));
  const camSun = camera.position.length();
  const camLy = camSun / A.LY_AU;
  const S = state.settings;
  const scr = new Map();
  for (const b of solar.list) {
    const p = project(b.pos, W, H);
    const dist = camera.position.distanceTo(b.pos);
    b.pxR = (b.displayR / dist) * projScale;
    scr.set(b, p);
    if (b.pxR > 2.5 && texBudget-- > 0) solar.ensureTexture(b);
  }
  for (const item of labels) {
    const e = item.ent;
    if (item.poi) {
      const b = item.ent;
      const show = S.pois && b.pxR > 40 && !fly;
      if (!show) { hideLabel(item); continue; }
      const w = item.getPos();
      // skrýt body na odvrácené straně
      if (item.poi.ringKm === undefined && w.clone().sub(b.pos).dot(tmp2.copy(camera.position).sub(w)) < 0) { hideLabel(item); continue; }
      const p = project(w, W, H);
      if (!p) { hideLabel(item); continue; }
      setLabel(item, p[0], p[1], false, 0);
      continue;
    }
    if (solar.bodies.has(e?.id) && item.kind !== 'galaxy') {
      const b = e, p = scr.get(b);
      let show = !!p && (S.labels || b === selected);
      if (show && b.kind === 'probe' && !b.active) show = false;
      if (show && b.kind === 'sun') show = camSun < 3e5;
      if (show && b.parent) {
        const lp = b.data.l2 ? earth : b.parent; // JWST se schová, pokud splývá se Zemí
        const pp = scr.get(lp);
        const sep = pp ? Math.hypot(p[0] - pp[0], p[1] - pp[1]) : 999;
        const need = b.kind === 'moon' ? (b.parent === selected || b === selected ? 9 : 16) : 12;
        show = (sep > need || b === selected) && camSun < 2e4;
        // měsíc schovaný za planetou
        if (show && b.kind === 'moon' && pp && sep < b.parent.pxR && camera.position.distanceTo(b.pos) > camera.position.distanceTo(b.parent.pos)) show = false;
      }
      if (show && behindDisk(p, scr, b)) show = false;
      b.labelShown = show;
      if (!show) { hideLabel(item); continue; }
      setLabel(item, p[0], p[1], b.pxR > 5, b.pxR);
      continue;
    }
    if (item.kind === 'sat') {
      const p = (S.labels || e === selected) && sats.isShown(e) && project(e.pos, W, H);
      if (!p || behindDisk(p, scr, e)) hideLabel(item); else setLabel(item, p[0], p[1], false, 0);
      continue;
    }
    if (item.kind === 'port') {
      const sp = item.port, owner = $('sat-owner').value;
      let show = $('ports-on').checked && earth.pxR > 40 && !fly && (!owner || sp.country === owner);
      const w = show && item.getPos();
      if (show && w.clone().sub(earth.pos).dot(tmp2.copy(camera.position).sub(w)) < 0) show = false; // odvrácená strana
      const p = show && project(w, W, H);
      if (!p) hideLabel(item); else setLabel(item, p[0], p[1], false, 0);
      continue;
    }
    // ostatní popisky (oblasti, hvězdy, galaxie)
    let show = S.labels;
    if (item.kind === 'constellation') show = S.constellations && camLy < 1.5;
    else if (item.kind === 'skystar') show = S.labels && camLy < 1.5;
    else if (item.range) show = show && camSun > item.range[0] && camSun < item.range[1];
    if (item.kind === 'region' && !S.belts && e?.id !== 'helio') show = false;
    if (item.kind === 'region' && e?.id === 'helio' && !S.helio) show = false;
    if (e === selected && item.kind !== 'galaxy') show = true;
    const p = show && project(item.getPos(), W, H);
    if (!p || behindDisk(p, scr)) { hideLabel(item); continue; }
    setLabel(item, p[0], p[1], false, 0);
  }
  // dráhy
  for (const b of solar.list) {
    if (!b.orbitLine) continue;
    if (b.kind === 'moon') {
      const vis = S.orbits && (b.labelShown || b === selected);
      b.orbitFrame.visible = vis;
      continue;
    }
    const near = camera.position.distanceTo(b.pos) / b.displayR;
    b.orbitLine.visible = S.orbits;
    b.orbitLine.material.opacity = b.orbitLine.userData.baseOpacity * THREE.MathUtils.smoothstep(near, 30, 400) * (1 - THREE.MathUtils.smoothstep(camSun, 3e3, 3e4));
  }
}

// --- čas ---
const speedSel = $('speed');
const speedVals = [...speedSel.options].map((o) => +o.value);
speedSel.onchange = () => { state.speed = +speedSel.value; };
$('btn-pause').onclick = togglePause;
function togglePause() { state.paused = !state.paused; $('btn-pause').textContent = state.paused ? '▶' : '⏸'; $('btn-pause').classList.toggle('on', state.paused); }
$('btn-reverse').onclick = () => { state.dir *= -1; $('btn-reverse').classList.toggle('on', state.dir < 0); };
$('btn-now').onclick = () => { state.simMs = Date.now(); state.speed = 1; speedSel.value = '1'; state.dir = 1; $('btn-reverse').classList.remove('on'); if (state.paused) togglePause(); };
$('date-input').onchange = (e) => { const t = new Date(e.target.value).getTime(); if (!isNaN(t)) state.simMs = t; };
function setSpeedIndex(delta) {
  const i = THREE.MathUtils.clamp(speedVals.indexOf(state.speed) + delta, 0, speedVals.length - 1);
  state.speed = speedVals[i]; speedSel.value = String(speedVals[i]);
}
const MIN_MS = Date.UTC(1000, 0, 1), MAX_MS = Date.UTC(3000, 0, 1);

// --- přepínače ---
document.querySelectorAll('[data-set]').forEach((cb) => {
  cb.onchange = () => {
    state.settings[cb.dataset.set] = cb.checked;
    if (cb.dataset.set === 'pois') rebuildPoiLabels();
  };
});
$('btn-help').onclick = () => { $('help').hidden = !$('help').hidden; };
$('help-close').onclick = () => { $('help').hidden = true; };
$('btn-hide').onclick = () => document.body.classList.toggle('ui-hidden');
$('btn-show').onclick = () => document.body.classList.remove('ui-hidden');

// --- skrývání panelů: na počítači otevřené, na mobilu zavřené (volný výhled) ---
const mobile = matchMedia('(max-width: 700px)').matches;
const bodyCls = document.body.classList;
if (!mobile) bodyCls.add('show-tree', 'show-planets', 'show-views');
const togglePanel = (cls) => {
  const open = !bodyCls.contains(cls);
  if (mobile && cls !== 'show-planets') bodyCls.remove('show-tree', 'show-views', 'show-sats'); // na mobilu jen jeden velký panel
  bodyCls.toggle(cls, open);
};
$('t-tree').onclick = () => togglePanel('show-tree');
$('t-planets').onclick = () => togglePanel('show-planets');
$('t-views').onclick = () => togglePanel('show-views');
$('t-sats').onclick = () => togglePanel('show-sats');
$('date').onclick = () => bodyCls.toggle('m-time');
$('info-body').addEventListener('click', (ev) => { if (ev.target.closest('h1')) $('info').classList.toggle('collapsed'); });
// výška spodního doku pro umístění bočních panelů
new ResizeObserver(() => document.documentElement.style.setProperty('--dock-h', `${$('dock').offsetHeight}px`)).observe($('dock'));
function afterSelect(e) {
  planetBar.highlight(e.id);
  $('info').classList.toggle('collapsed', mobile);
  if (mobile) bodyCls.remove('show-tree', 'show-views', 'show-sats');
}

// --- družice, kosmodromy, živý přenos z ISS ---
const notable = [];
// ID stálých přenosů NASA na YouTube (NASA je občas mění – pak pomůže odkaz na nasa.gov v okně)
const playLive = (id) => {
  $('live-frame').src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1`;
  document.querySelectorAll('[data-live]').forEach((b) => b.classList.toggle('on', b.dataset.live === id));
};
document.querySelectorAll('[data-live]').forEach((b) => { b.onclick = () => playLive(b.dataset.live); });
function openLive() {
  playLive(document.querySelector('[data-live].on').dataset.live);
  $('livewin').hidden = false;
}
$('iss-live').onclick = openLive;
$('live-close').onclick = () => { $('livewin').hidden = true; $('live-frame').src = 'about:blank'; };
// družice jsou po spuštění vypnuté; data se stáhnou až při prvním zapnutí
function enableSats() {
  $('sat-on').checked = true;
  sats.setEnabled(true);
  return loadSats();
}
$('sat-on').onchange = (ev) => { if (ev.target.checked) enableSats(); else sats.setEnabled(false); };
$('sat-orbit').onchange = (ev) => sats.setOrbit(ev.target.checked);
$('sat-owner').onchange = (ev) => { sats.setOwner(ev.target.value); satStatus(); };
document.querySelectorAll('[data-sat]').forEach((b) => { b.onclick = async () => { await enableSats(); const e = sats.get(+b.dataset.sat); if (e) select(e); }; });
$('sat-search').oninput = async (ev) => {
  await enableSats();
  const res = $('sat-results'); res.innerHTML = '';
  for (const e of sats.search(ev.target.value)) {
    const b = document.createElement('button'); b.textContent = e.name; b.onclick = () => select(e); res.appendChild(b);
  }
};
function satStatus() {
  if (!sats.loaded) return;
  $('sat-status').textContent = !sats.timeOk ? 'Skryté: polohy družic jen ±30 dní od dneška'
    : `Zobrazeno ${fmtNum(sats.visibleCount)} · data stará ${Math.max(0, sats.dataAgeH).toFixed(1).replace('.', ',')} h`;
}
let satsLoading = null;
const loadSats = () => satsLoading || (satsLoading = sats.load().then(() => {
  const counts = sats.counts();
  for (const c of CATEGORIES) {
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" ${c.on ? 'checked' : ''}><span class="sw" style="background:${c.color}"></span><span></span>`;
    l.lastChild.textContent = `${c.name} (${fmtNum(counts[c.id] || 0)})`;
    l.firstChild.onchange = (ev) => { sats.setCategory(c.id, ev.target.checked); satStatus(); };
    $('sat-cats').appendChild(l);
  }
  for (const [code, n] of sats.owners().slice(0, 30)) {
    const o = document.createElement('option'); o.value = code; o.textContent = `${ownerName(code)} (${fmtNum(n)})`; $('sat-owner').appendChild(o);
  }
  for (const id of [ISS_NORAD, TIANGONG_NORAD, HUBBLE_NORAD]) {
    const e = sats.get(id);
    if (!e) continue;
    notable.push(e);
    addLabel({ text: e.name, kind: 'sat', color: e.color, ent: e, getPos: () => e.pos });
  }
  const iss = sats.get(ISS_NORAD);
  if (iss) iss.info.actions = [['📺 Živý přenos', openLive]];
  satStatus();
}).catch((err) => { satsLoading = null; $('sat-status').textContent = `${err.message}. Zkus to později.`; }));
setInterval(satStatus, 5000);

for (const sp of SPACEPORTS) {
  const item = addLabel({ text: `🚀 ${sp.name}`, kind: 'port', getPos: () => poiWorld(earth, sp, sp._w || (sp._w = new THREE.Vector3())) });
  item.port = sp;
  item.el.title = sp.desc;
  item.el.addEventListener('click', () => { select(earth, { doFly: false }); flyToPoi(earth, sp); });
}

// klik do scény vybere nejbližší družici
let downXY = null;
canvas.addEventListener('pointerdown', (ev) => { downXY = [ev.clientX, ev.clientY]; });
canvas.addEventListener('pointerup', (ev) => {
  if (!downXY || Math.hypot(ev.clientX - downXY[0], ev.clientY - downXY[1]) > 5) return;
  const e = sats.pick(ev.clientX, ev.clientY, innerWidth, innerHeight, camera);
  if (e) select(e);
});

// lišta planet s miniaturami
const planetBar = (() => {
  const items = ['sun', 'mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'].map((id) => {
    const b = id === 'sun' ? sun : solar.bodies.get(id);
    const el = document.createElement('button');
    el.className = `pl pl-${id}`; el.title = b.name;
    el.innerHTML = `<span class="thumb"></span><span class="nm"></span>`;
    el.querySelector('.nm').textContent = b.name;
    if (b.data.texture) el.querySelector('.thumb').style.backgroundImage = `url(${b.data.texture})`;
    el.onclick = () => select(b);
    $('planetbar').appendChild(el);
    return [id, el];
  });
  return { highlight: (id) => items.forEach(([i, el]) => el.classList.toggle('sel', i === id)) };
})();
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') return;
  if (e.code === 'Space') { e.preventDefault(); togglePause(); }
  else if (e.key === '+' || e.key === '=') setSpeedIndex(1);
  else if (e.key === '-') setSpeedIndex(-1);
  else if (e.key === 'Escape') { $('help').hidden = true; deselect(); }
  else if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('ui-hidden');
  else if (e.key === 'f' || e.key === 'F') { if (selected) startFly(selected, focusDist(selected)); }
  else if (e.key === 'z' || e.key === 'Z') { const cb = document.querySelector('[data-set=exaggerate]'); cb.checked = !cb.checked; cb.onchange(); }
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
});

// --- hlavní smyčka ---
let last = performance.now(), liveTimer = 0, dateTimer = 0, frames = 0;
const dateFmt = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

function frame(now) {
  const realDt = (now - last) / 1000, dt = Math.min(realDt, 0.1); last = now;
  // v reálném čase posouvat o skutečně uplynulý čas, ať se hodiny nezpožďují po zaseknutí nebo skryté záložce
  const simDt = state.speed === 1 ? realDt : dt;
  if (!state.paused) state.simMs = THREE.MathUtils.clamp(state.simMs + simDt * 1000 * state.speed * state.dir, MIN_MS, MAX_MS);
  const d = A.daysSinceJ2000(state.simMs);
  const exTarget = state.settings.exaggerate ? 1 : 0;
  state.exT += (exTarget - state.exT) * Math.min(1, dt * 2.5);
  if (Math.abs(state.exT - exTarget) < 1e-4) state.exT = exTarget;

  solar.update(d, state.exT);
  sats.update(state.simMs, camera, selected, notable, dt);
  updateCamera(dt);
  solar.updateView(camera);
  sun.mesh.material.uniforms.uTime.value = now / 1000;
  const W = innerWidth, H = innerHeight;
  env.update(d, camera, state.settings, H, renderer.getPixelRatio());
  texBudget = 1;
  updateLabelsAndVisibility(W, H);

  // záře jen v okolí Slunce; mezi hvězdami a u galaxie by přepalovala
  const bloomK = BLOOM * (1 - THREE.MathUtils.smoothstep(camera.position.length() / A.LY_AU, 0.05, 2));
  bloom.strength = bloomK;
  if (state.settings.bloom && bloomK > 0.01) composer.render(); else renderer.render(scene, camera);
  sats.renderModel(renderer, camera, selected);

  dateTimer -= dt;
  if (dateTimer <= 0) {
    dateTimer = 0.1;
    $('date').textContent = dateFmt.format(new Date(state.simMs));
    const y = new Date(state.simMs).getUTCFullYear();
    $('time-warn').hidden = y >= 1800 && y <= 2050;
    const cd = camera.position.distanceTo(controls.target);
    $('scale').textContent = `Vzdálenost kamery: ${fmtDist(cd)}`;
  }
  liveTimer -= dt;
  if (liveTimer <= 0) { liveTimer = 0.25; info.updateLive(); }
  if (++frames === 3) $('loading').classList.add('done');
  requestAnimationFrame(frame);
}

// úvod: přehled vnitřní soustavy, pak přelet k Zemi
controls.target.set(0, 0, 0);
camera.position.set(0, 1.6, 3.2);
solar.update(A.daysSinceJ2000(state.simMs), 0);
select(earth, { dir: new THREE.Vector3(-0.3, 0.25, 1).normalize() });
requestAnimationFrame(frame);
