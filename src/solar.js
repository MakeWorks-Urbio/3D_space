// 3D tělesa sluneční soustavy: Slunce, planety, trpasličí planety, měsíce, kometa, sondy.
import * as THREE from 'three';
import * as A from './astro.js';
import { SUN, PLANETS, DWARFS, COMETS, PROBES } from './data/bodies.js';
import { planetCanvas, canvasTexture, ringCanvas, glowCanvas, hashStr } from './textures.js';
import { sunMaterial, earthMaterial, atmosphereMaterial } from './shaders.js';

const KM = 1 / A.AU_KM;
const SPHERE = new THREE.SphereGeometry(1, 96, 64);
const SPHERE_LO = new THREE.SphereGeometry(1, 40, 24);
const loader = new THREE.TextureLoader();
export const EXAG = { body: 200, sun: 25 };

const lerp = (a, b, t) => a + (b - a) * t;
const lerpLog = (a, b, t) => a * Math.pow(b / a, t);
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

function loadTex(url, onLoad, onError) {
  loader.load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; onLoad(t); }, undefined, onError);
}

// Zhuštění vzdáleností měsíců v režimu zvětšených těles (poměr a/R -> nový poměr)
function compressedRatio(x) {
  return 1 + 1.6 * Math.sqrt(Math.max(Math.min(x, 40) - 1, 0)) + 2 * Math.log(Math.max(x / 40, 1));
}

export class Body {
  constructor(data, kind, parent = null) {
    this.data = data; this.id = data.id; this.name = data.name; this.kind = kind; this.parent = parent;
    this.radiusAU = (data.radiusKm ?? data.r ?? 1) * KM;
    this.displayR = this.radiusAU;
    this.pos = new THREE.Vector3();
    this.group = new THREE.Group();
    this.tilt = new THREE.Group(); this.group.add(this.tilt);
    this.scaled = new THREE.Group(); this.tilt.add(this.scaled);
    this.mesh = null; this.orbitLine = null; this.children = [];
    this.pois = data.pois || [];
    this.W = 0; this.visible = true; this.textured = false;
  }
  get color() { return this.data.color || '#cccccc'; }
}

export function createSolarSystem(scene) {
  const bodies = new Map();
  const list = [];
  const orbitGroup = new THREE.Group(); scene.add(orbitGroup);
  const add = (b) => { bodies.set(b.id, b); list.push(b); scene.add(b.group); if (b.parent) b.parent.children.push(b); return b; };

  // --- Slunce ---
  const sun = add(new Body(SUN, 'sun'));
  sun.mesh = new THREE.Mesh(SPHERE, sunMaterial());
  sun.scaled.add(sun.mesh);
  sun.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(glowCanvas()), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  sun.group.add(sun.glow);
  setRotation(sun);
  const light = new THREE.PointLight(0xffffff, 3.2, 0, 0);
  scene.add(light);
  scene.add(new THREE.AmbientLight(0xffffff, 0.035));

  // --- planety a trpasličí planety ---
  for (const [arr, kind] of [[PLANETS, 'planet'], [DWARFS, 'dwarf'], [COMETS, 'comet']]) {
    for (const d of arr) {
      const b = add(new Body(d, kind, sun));
      if (kind === 'comet') buildComet(b); else buildSolid(b);
      b.orbitLine = makeOrbitLine(b.color, kind === 'planet' ? 0.45 : 0.3);
      orbitGroup.add(b.orbitLine);
      for (const m of d.moons || []) {
        const mb = add(new Body(m, 'moon', b));
        buildSolid(mb);
        mb.node = (hashStr(m.id) % 360) * A.DEG;
        mb.phase0 = m.phase !== undefined ? m.phase : hashStr(m.id + 'p') % 360;
        mb.orbitFrame = new THREE.Group();
        const pts = [];
        const e = m.e || 0;
        for (let i = 0; i <= 256; i++) {
          const E = (i / 256) * 2 * Math.PI;
          pts.push(new THREE.Vector3(Math.cos(E) - e, 0, -Math.sqrt(1 - e * e) * Math.sin(E)));
        }
        mb.orbitLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: m.special ? '#9fb7d8' : '#7f8fa8', transparent: true, opacity: 0.35, depthWrite: false }));
        mb.orbitFrame.add(mb.orbitLine);
        scene.add(mb.orbitFrame);
      }
    }
  }

  // --- sondy (jen značky) ---
  for (const p of PROBES) add(new Body({ ...p, radiusKm: 0.005 }, 'probe', sun));

  function setRotation(b) {
    const r = b.data.rot;
    if (!r) return;
    b.axes = A.poleAxes(r.alpha0, r.delta0);
    const m = new THREE.Matrix4().makeBasis(v3(b.axes.N), v3(b.axes.P), v3(b.axes.Z));
    b.tilt.quaternion.setFromRotationMatrix(m);
  }

  function buildSolid(b) {
    const d = b.data;
    setRotation(b);
    const geo = b.kind === 'moon' && (d.r || 0) < 300 ? SPHERE_LO : SPHERE;
    if (d.id === 'earth') {
      const mat = earthMaterial();
      b.mesh = new THREE.Mesh(geo, mat);
      const fallback = canvasTexture(planetCanvas(d.proc, d.id));
      mat.uniforms.dayMap.value = fallback; mat.uniforms.specMap.value = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
      mat.uniforms.specMap.value.needsUpdate = true;
      mat.uniforms.nightMap.value = mat.uniforms.specMap.value;
      loadTex(d.texture, (t) => { mat.uniforms.dayMap.value = t; });
      loadTex(d.specular, (t) => { t.colorSpace = THREE.NoColorSpace; mat.uniforms.specMap.value = t; });
      loadTex(d.night, (t) => { mat.uniforms.nightMap.value = t; mat.uniforms.hasNight.value = 1; });
      loadTex(d.normal, (t) => { t.colorSpace = THREE.NoColorSpace; mat.uniforms.normalMap.value = t; mat.uniforms.hasNormal.value = 1; });
      b.sunUniforms = [mat.uniforms.sunDir];
      b.textured = true;
      // mraky
      const cm = new THREE.MeshPhongMaterial({ transparent: true, depthWrite: false, opacity: 0.9, shininess: 0 });
      b.clouds = new THREE.Mesh(SPHERE, cm); b.clouds.scale.setScalar(1.008); b.clouds.visible = false;
      loadTex(d.clouds, (t) => { cm.map = t; cm.alphaMap = t; t.colorSpace = THREE.SRGBColorSpace; cm.needsUpdate = true; b.clouds.visible = true; });
      b.scaled.add(b.clouds);
    } else {
      const mat = new THREE.MeshPhongMaterial({ color: d.color || (d.proc && d.proc.c2) || '#aaaaaa', shininess: 3, specular: 0x111111 });
      b.mesh = new THREE.Mesh(geo, mat);
      if (d.texture) {
        loadTex(d.texture, (t) => {
          mat.map = t; mat.color.set(d.tint || '#ffffff');
          if (d.bump === 'self') { mat.bumpMap = t; mat.bumpScale = d.bumpScale; } // přibližný reliéf odvozený z fotomapy
          mat.needsUpdate = true; b.textured = true;
        }, () => { b.textured = false; b.needsProc = true; });
        if (d.bump && d.bump !== 'self') loadTex(d.bump, (t) => { t.colorSpace = THREE.NoColorSpace; mat.bumpMap = t; mat.bumpScale = d.bumpScale; mat.needsUpdate = true; });
        b.textured = 'loading';
      } else b.needsProc = !!d.proc;
      if (d.clouds) { // Venuše: neprůhledná oblačnost, při přiblížení zprůhlední a ukáže povrch
        const cm = new THREE.MeshPhongMaterial({ transparent: true, depthWrite: false, shininess: 0 });
        b.clouds = new THREE.Mesh(SPHERE, cm); b.clouds.scale.setScalar(1.01); b.clouds.visible = false;
        loadTex(d.clouds, (t) => { cm.map = t; cm.needsUpdate = true; b.clouds.visible = true; });
        b.scaled.add(b.clouds);
      }
    }
    if (d.oblate) b.mesh.scale.y = 1 - d.oblate;
    if (d.ellipsoid) b.mesh.scale.set(d.ellipsoid[0], d.ellipsoid[1], d.ellipsoid[2]);
    b.scaled.add(b.mesh);
    if (d.atmosphere) {
      const thick = d.id === 'venus' ? 1.05 : d.id === 'titan' ? 1.08 : 1.03;
      const am = atmosphereMaterial(d.atmosphere, d.id === 'earth' ? 1.6 : 1.0, d.id === 'titan' || d.id === 'venus' ? 2.2 : 3.5);
      const atm = new THREE.Mesh(SPHERE, am); atm.scale.setScalar(thick);
      b.scaled.add(atm);
      b.sunUniforms = (b.sunUniforms || []).concat([am.uniforms.sunDir]);
    }
    if (d.rings) buildRings(b, d.rings);
  }

  function buildRings(b, r) {
    const R = b.data.radiusKm, inner = r.inner / R, outer = r.outer / R;
    const g = new THREE.RingGeometry(inner, outer, 256, 2);
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (Math.hypot(pos.getX(i), pos.getY(i)) - inner) / (outer - inner), 0.5);
    const tex = canvasTexture(ringCanvas(r.kind, r.inner, r.outer));
    const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(g, mat);
    ring.rotation.x = -Math.PI / 2;
    b.scaled.add(ring);
    b.rings = ring;
  }

  function buildComet(b) {
    b.mesh = new THREE.Mesh(SPHERE_LO, new THREE.MeshPhongMaterial({ color: '#555049' }));
    b.mesh.scale.set(1.4, 0.8, 0.9);
    b.scaled.add(b.mesh);
    // koma + dva ohony (prachový a iontový), orientované od Slunce
    b.coma = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(glowCanvas('rgba(220,240,255,1)', 'rgba(150,200,255,0.3)')), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    b.group.add(b.coma);
    b.tail = new THREE.Group(); b.group.add(b.tail);
    const mk = (n, color, spread, curve) => {
      const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), c = new THREE.Color(color);
      for (let i = 0; i < n; i++) {
        const t = Math.pow(Math.random(), 0.7), s = spread * t + 0.002;
        pos[i * 3] = (Math.random() - 0.5) * s + curve * t * t;
        pos[i * 3 + 1] = (Math.random() - 0.5) * s;
        pos[i * 3 + 2] = t;
        const f = (1 - t) * (0.5 + Math.random() * 0.5);
        col[i * 3] = c.r * f; col[i * 3 + 1] = c.g * f; col[i * 3 + 2] = c.b * f;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      pts.frustumCulled = false;
      return pts;
    };
    b.tail.add(mk(6000, '#fff2d0', 0.12, 0.12), mk(4000, '#8fc8ff', 0.03, 0));
  }

  function makeOrbitLine(color, opacity) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(721 * 3), 3));
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    l.frustumCulled = false; l.userData.baseOpacity = opacity;
    return l;
  }

  function refreshOrbit(b, d) {
    const pts = A.orbitPoints(b.data.orbit, d, 720), arr = b.orbitLine.geometry.attributes.position.array;
    pts.forEach((p, i) => { const s = A.eclToScene(p); arr[i * 3] = s[0]; arr[i * 3 + 1] = s[1]; arr[i * 3 + 2] = s[2]; });
    b.orbitLine.geometry.attributes.position.needsUpdate = true;
    b.orbitD = d;
  }

  // Procedurální textura až ve chvíli, kdy je těleso na obrazovce dost velké
  function ensureTexture(b) {
    if (!b.needsProc || !b.mesh) return;
    b.needsProc = false;
    const big = b.kind !== 'moon' || (b.data.r || 0) > 500;
    const tex = canvasTexture(planetCanvas(b.data.proc, b.id, b.pois, big ? 1024 : 512));
    b.mesh.material.map = tex; b.mesh.material.color.set('#ffffff'); b.mesh.material.needsUpdate = true;
    b.textured = true;
  }

  const tmpQ = new THREE.Quaternion(), tmpM = new THREE.Matrix4(), tmpV = new THREE.Vector3();

  function update(d, exT) {
    const bodyScale = lerpLog(1, EXAG.body, exT);
    // Měsíc a Země (Země = barycentrum − podíl Měsíce)
    const moonKm = A.moonGeocentric(d);
    for (const b of list) {
      const data = b.data;
      if (b.kind === 'sun') {
        b.displayR = b.radiusAU * lerpLog(1, EXAG.sun, exT);
        b.W = A.primeMeridian(data.rot, d);
      } else if (b.kind === 'planet' || b.kind === 'dwarf' || b.kind === 'comet') {
        let p = A.eclipticPosition(data.orbit, d);
        if (b.id === 'earth') p = A.earthFromEMB(p, moonKm);
        b.pos.set(...A.eclToScene(p));
        b.displayR = b.radiusAU * bodyScale;
        if (data.rot) b.W = A.primeMeridian(data.rot, d);
        if (b.orbitD === undefined || Math.abs(d - b.orbitD) > 3650) refreshOrbit(b, d);
      } else if (b.kind === 'moon') {
        updateMoon(b, d, exT, bodyScale, moonKm);
      } else if (b.kind === 'probe') {
        updateProbe(b, d);
      }
      b.group.position.copy(b.pos);
      b.scaled.scale.setScalar(b.displayR);
      if (b.mesh && b.kind !== 'moon' && data.rot) b.mesh.rotation.y = (b.W % 360) * A.DEG;
      if (b.clouds) b.clouds.rotation.y = ((b.W * 1.02) % 360) * A.DEG;
    }
  }

  // Část závislá na kameře – volat až po pohybu kamery v daném snímku
  function updateView(camera) {
    updateSunAndComets(camera);
    // směr ke Slunci ve view-space pro vlastní shadery
    for (const b of list) {
      if (!b.sunUniforms) continue;
      tmpV.copy(b.pos).negate().normalize().transformDirection(camera.matrixWorldInverse);
      for (const u of b.sunUniforms) u.value.copy(tmpV);
    }
    const venus = bodies.get('venus');
    if (venus.clouds) venus.clouds.material.opacity = THREE.MathUtils.smoothstep(camera.position.distanceTo(venus.pos) / venus.displayR, 1.4, 2.6) * 0.7 + 0.3;
  }

  function updateMoon(b, d, exT, bodyScale, moonKm) {
    const m = b.data, par = b.parent, Rp = par.data.radiusKm;
    const ratio = lerp(m.a / Rp, compressedRatio(m.a / Rp), exT);
    const dist = par.radiusAU * bodyScale * ratio; // vzdálenost na displeji pro poloosu a
    b.displayR = b.radiusAU * bodyScale;
    let rel, normal;
    if (m.special === 'luna') {
      const now = v3(A.eclToScene(moonKm)), next = v3(A.eclToScene(A.moonGeocentric(d + 0.05)));
      normal = new THREE.Vector3().crossVectors(now, next).normalize();
      const r = now.length();
      rel = now.normalize().multiplyScalar(dist * (r / m.a));
      // dráha Měsíce: kružnice v aktuální rovině
      tmpM.makeBasis(now.clone().normalize(), normal, new THREE.Vector3().crossVectors(now, normal).normalize());
      b.orbitFrame.quaternion.setFromRotationMatrix(tmpM);
      b.orbitFrame.scale.setScalar(dist);
    } else {
      const theta = (b.phase0 + (360 * d) / m.P) * A.DEG;
      let x = Math.cos(theta), z = -Math.sin(theta);
      if (m.e) {
        const E = A.solveKepler(theta, m.e);
        x = Math.cos(E) - m.e; z = -Math.sqrt(1 - m.e * m.e) * Math.sin(E);
      }
      tmpQ.copy(par.tilt.quaternion)
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.node))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (m.i || 0) * A.DEG));
      rel = new THREE.Vector3(x, 0, z).applyQuaternion(tmpQ).multiplyScalar(dist);
      normal = new THREE.Vector3(0, 1, 0).applyQuaternion(tmpQ);
      b.orbitFrame.quaternion.copy(tmpQ);
      b.orbitFrame.scale.setScalar(dist);
    }
    b.pos.copy(par.pos).add(rel);
    b.orbitFrame.position.copy(par.pos);
    // vázaná rotace: nultý poledník míří k mateřské planetě
    const X = rel.clone().negate().normalize();
    const Y = normal.clone().sub(X.clone().multiplyScalar(normal.dot(X))).normalize();
    const Z = new THREE.Vector3().crossVectors(X, Y);
    b.tilt.quaternion.setFromRotationMatrix(tmpM.makeBasis(X, Y, Z));
    b.mesh.rotation.y = 0;
    b.relDist = rel.length();
  }

  function updateProbe(b, d) {
    const p = b.data;
    const year = 2000 + d / 365.25;
    b.active = year >= p.from;
    if (p.l2) {
      const earth = bodies.get('earth').pos;
      b.pos.copy(earth).multiplyScalar(1 + 0.01 / earth.length());
    } else {
      const dist = p.dist + p.vel * (year - 2025);
      b.pos.copy(v3(A.radecToScene(p.ra, p.dec))).multiplyScalar(Math.max(dist, 1));
    }
  }

  function updateSunAndComets(camera) {
    const camD = camera.position.distanceTo(sun.pos);
    const s = Math.max(sun.displayR * 5, camD * 0.004);
    sun.glow.scale.set(s, s, 1);
    sun.glow.material.opacity = 0.45 * (1 - THREE.MathUtils.smoothstep(camD, 3e4, 5e5));
    for (const b of list) {
      if (b.kind !== 'comet') continue;
      const r = b.pos.length();
      const act = THREE.MathUtils.clamp((5 - r) / 4, 0, 1);
      const L = 0.5 * Math.min(Math.pow(1 / Math.max(r, 0.3), 1.5), 3) * act;
      b.tail.visible = L > 0.001;
      b.tail.scale.set(L, L, L);
      b.tail.lookAt(tmpV.copy(b.pos).multiplyScalar(2));
      b.tail.children.forEach((c) => { c.material.opacity = act; });
      const cs = Math.max(0.002, 0.03 * act);
      b.coma.scale.set(cs, cs, 1);
      b.coma.material.opacity = 0.15 + act * 0.85;
    }
  }

  return { bodies, list, update, updateView, ensureTexture, orbitGroup, sun };
}
