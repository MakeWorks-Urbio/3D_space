// Procedurální textury (canvas) – pro tělesa bez fotografické mapy a jako záloha.
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
export function hashStr(str) {
  let h = 2166136261;
  for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

function makeNoise(seed) {
  const r = rng(seed), p = new Uint8Array(512), v = new Float32Array(256);
  for (let i = 0; i < 256; i++) { p[i] = i; v[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  const s = (t) => t * t * (3 - 2 * t);
  return (x, y, z) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    const fx = s(x - X), fy = s(y - Y), fz = s(z - Z);
    const xi = X & 255, yi = Y & 255, zi = Z & 255;
    const g = (a, b, c) => v[p[p[p[xi + a] + yi + b] + zi + c]];
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(g(0, 0, 0), g(1, 0, 0), fx), l(g(0, 1, 0), g(1, 1, 0), fx), fy),
      l(l(g(0, 0, 1), g(1, 0, 1), fx), l(g(0, 1, 1), g(1, 1, 1), fx), fy), fz);
  };
}

const hex = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (t) => Math.max(0, Math.min(1, t));

// Vyplní pixely funkcí f(x,y,z, lat, lon) -> [r,g,b] na jednotkové kouli
function fill(ctx, W, H, f) {
  const img = ctx.createImageData(W, H), d = img.data;
  for (let j = 0; j < H; j++) {
    const lat = Math.PI / 2 - ((j + 0.5) / H) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let i = 0; i < W; i++) {
      const lon = ((i + 0.5) / W) * 2 * Math.PI - Math.PI;
      const c = f(cl * Math.cos(lon), sl, -cl * Math.sin(lon), lat, lon);
      const k = (j * W + i) * 4;
      d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function spot(ctx, W, H, latDeg, lonDeg, rDeg, draw) {
  const y = ((90 - latDeg) / 180) * H, ry = (rDeg / 180) * H;
  const rx = ry / Math.max(Math.cos(latDeg * Math.PI / 180), 0.15);
  for (const off of [-W, 0, W]) {
    const x = ((lonDeg + 180) / 360) * W + off;
    if (x + rx < 0 || x - rx > W) continue;
    ctx.save(); ctx.translate(x, y); ctx.scale(rx, ry); draw(ctx); ctx.restore();
  }
}

function blob(color, alpha = 1) {
  return (ctx) => {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    const [r, gg, b] = hex(color);
    g.addColorStop(0, `rgba(${r},${gg},${b},${alpha})`);
    g.addColorStop(0.6, `rgba(${r},${gg},${b},${alpha * 0.7})`);
    g.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, 2 * Math.PI); ctx.fill();
  };
}

function crater(bright = false) {
  return (ctx) => {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    if (bright) {
      g.addColorStop(0, 'rgba(255,255,250,0.55)'); g.addColorStop(0.5, 'rgba(255,255,250,0.2)'); g.addColorStop(1, 'rgba(255,255,250,0)');
    } else {
      g.addColorStop(0, 'rgba(0,0,0,0.28)'); g.addColorStop(0.72, 'rgba(0,0,0,0.18)');
      g.addColorStop(0.85, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    }
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, 2 * Math.PI); ctx.fill();
  };
}

function craters(ctx, W, H, r, n, bright = 0) {
  for (let k = 0; k < n; k++) {
    const lat = Math.asin(2 * r() - 1) * 180 / Math.PI, lon = r() * 360 - 180;
    const size = 0.6 + Math.pow(r(), 4) * 9;
    spot(ctx, W, H, lat, lon, size, crater(r() < bright));
  }
}

// Velký kruh náhodně orientovaný – lineae Europy
function greatCircles(ctx, W, H, r, n, color, width) {
  ctx.strokeStyle = color; ctx.lineWidth = width;
  for (let k = 0; k < n; k++) {
    const a = [r() - 0.5, r() - 0.5, r() - 0.5], len = Math.hypot(...a);
    const u = a.map((x) => x / len), t = [u[1], -u[0], 0];
    const tl = Math.hypot(...t) || 1; const tt = t.map((x) => x / tl);
    const w = [u[1] * tt[2] - u[2] * tt[1], u[2] * tt[0] - u[0] * tt[2], u[0] * tt[1] - u[1] * tt[0]];
    const start = r() * Math.PI * 2, span = 0.6 + r() * 2;
    ctx.beginPath(); let px = null;
    for (let s = 0; s <= 80; s++) {
      const ang = start + (s / 80) * span;
      const v = [0, 1, 2].map((i) => tt[i] * Math.cos(ang) + w[i] * Math.sin(ang));
      const lat = Math.asin(v[1]), lon = Math.atan2(-v[2], v[0]);
      const x = ((lon + Math.PI) / (2 * Math.PI)) * W, y = ((Math.PI / 2 - lat) / Math.PI) * H;
      if (px === null || Math.abs(x - px) > W / 2) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      px = x;
    }
    ctx.stroke();
  }
}

export function planetCanvas(proc, seedName, pois = [], W = 1024) {
  const H = W / 2;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const seed = hashStr(seedName), r = rng(seed), n = makeNoise(seed);
  const fbm = (x, y, z, oct = 5, f = 2) => {
    let s = 0, a = 0.5, tot = 0;
    for (let o = 0; o < oct; o++) { s += a * n(x * f + 31.7, y * f + 17.3, z * f + 5.1); tot += a; a *= 0.5; f *= 2.03; }
    return s / tot;
  };
  const st = proc.style;
  const c1 = hex(proc.c1 || '#888888'), c2 = hex(proc.c2 || '#bbbbbb');

  if (st === 'rocky' || st === 'icy') {
    fill(ctx, W, H, (x, y, z) => {
      const t = fbm(x, y, z, 5, 2.2), m = fbm(x, y, z, 2, 0.8);
      return mix(c1, c2, clamp01((t - 0.3) * 1.8 * (0.6 + m * 0.8)));
    });
    craters(ctx, W, H, r, proc.craters || 50, st === 'icy' ? 0.15 : 0.05);
  } else if (st === 'banded') {
    const pal = proc.palette.map(hex);
    fill(ctx, W, H, (x, y, z, lat) => {
      const turb = fbm(x * 2, y * 0.6, z * 2, 4, 3) - 0.5;
      const b = (Math.sin(lat * 14 + turb * 2.2) * 0.5 + 0.5) * (pal.length - 1);
      const i = Math.floor(b), c = mix(pal[i], pal[Math.min(i + 1, pal.length - 1)], b - i);
      return mix(c, [255, 255, 255], fbm(x, y, z, 3, 6) * 0.08);
    });
  } else if (st === 'clouds') {
    fill(ctx, W, H, (x, y, z, lat) => mix(c1, c2, clamp01(fbm(x * 1.5, y * 3, z * 1.5, 5, 2) * 1.3 - 0.15 + Math.sin(lat * 6) * 0.08)));
  } else if (st === 'earth') {
    fill(ctx, W, H, (x, y, z, lat) => {
      const h = fbm(x, y, z, 6, 1.6);
      if (Math.abs(lat) > 1.25) return [235, 240, 245];
      if (h < 0.52) return mix([10, 30, 80], [30, 70, 140], h / 0.52);
      return mix([60, 110, 50], [150, 130, 90], clamp01((h - 0.52) * 4));
    });
  } else if (st === 'io') {
    fill(ctx, W, H, (x, y, z) => mix([200, 170, 60], [235, 225, 140], fbm(x, y, z, 5, 2.5)));
    for (let k = 0; k < 160; k++) {
      const col = ['#3a2410', '#8a3a1a', '#f4f0d8', '#c8601c', '#2a1a10'][Math.floor(r() * 5)];
      spot(ctx, W, H, Math.asin(2 * r() - 1) * 57.3, r() * 360 - 180, 1 + r() * 4, blob(col, 0.8));
    }
  } else if (st === 'europa') {
    fill(ctx, W, H, (x, y, z) => mix([200, 185, 160], [240, 235, 225], fbm(x, y, z, 5, 2)));
    greatCircles(ctx, W, H, r, 90, 'rgba(140,80,40,0.45)', 1.2);
    greatCircles(ctx, W, H, r, 40, 'rgba(120,60,30,0.6)', 2);
  } else if (st === 'ganymede') {
    fill(ctx, W, H, (x, y, z) => {
      const t = fbm(x, y, z, 5, 1.5);
      return t < 0.48 ? mix([70, 60, 50], [100, 88, 76], t * 2) : mix([150, 140, 128], [190, 182, 170], (t - 0.48) * 2);
    });
    craters(ctx, W, H, r, 120, 0.5);
  } else if (st === 'callisto') {
    fill(ctx, W, H, (x, y, z) => mix([55, 47, 40], [95, 82, 70], fbm(x, y, z, 5, 2.5)));
    craters(ctx, W, H, r, 500, 0.6);
  } else if (st === 'enceladus') {
    fill(ctx, W, H, (x, y, z) => mix([225, 230, 235], [250, 252, 255], fbm(x, y, z, 4, 3)));
    craters(ctx, W, H, r, 60, 0.1);
    ctx.strokeStyle = 'rgba(90,150,200,0.7)'; ctx.lineWidth = 3;
    for (let k = 0; k < 4; k++) {
      const y0 = H * (0.88 + k * 0.025);
      ctx.beginPath();
      for (let x = 0; x <= W; x += 8) ctx.lineTo(x, y0 + Math.sin(x / W * 12 + k) * 4);
      ctx.stroke();
    }
  } else if (st === 'titan') {
    fill(ctx, W, H, (x, y, z) => mix([190, 125, 50], [225, 165, 80], fbm(x, y, z, 4, 1.5)));
  } else if (st === 'iapetus') {
    // tmavá vedoucí polokoule se středem na 90° z. d. (lokální +Z)
    fill(ctx, W, H, (x, y, z) => {
      const edge = z + (fbm(x, y, z, 5, 3) - 0.5) * 0.6 - Math.abs(y) * 0.3;
      return edge > 0.05 ? mix([25, 20, 16], [60, 45, 35], fbm(x, y, z, 3, 4)) : mix([200, 195, 185], [235, 230, 222], fbm(x, y, z, 3, 4));
    });
    craters(ctx, W, H, r, 120, 0.1);
  } else if (st === 'miranda') {
    fill(ctx, W, H, (x, y, z) => {
      const b = Math.sin((x * 3 + fbm(x, y, z, 3, 2) * 4) * 6) * 0.5 + 0.5;
      return mix([110, 108, 104], [175, 172, 166], b * 0.6 + fbm(x, y, z, 4, 3) * 0.4);
    });
    craters(ctx, W, H, r, 60, 0.1);
  } else if (st === 'triton') {
    fill(ctx, W, H, (x, y, z, lat) => {
      const t = fbm(x, y, z, 5, 3);
      if (lat < -0.2 + (t - 0.5) * 0.4) return mix([215, 175, 165], [240, 210, 200], t);
      return mix([150, 145, 125], [200, 190, 170], (Math.sin(t * 40) * 0.5 + 0.5) * 0.5 + t * 0.5);
    });
    ctx.strokeStyle = 'rgba(70,50,45,0.5)'; ctx.lineWidth = 2;
    for (let k = 0; k < 40; k++) {
      const x0 = r() * W, y0 = H * (0.62 + r() * 0.15);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + 12 + r() * 20, y0 + 3); ctx.stroke();
    }
  } else if (st === 'pluto') {
    fill(ctx, W, H, (x, y, z, lat, lon) => {
      const t = fbm(x, y, z, 5, 2.5);
      const L = lon * 180 / Math.PI, B = lat * 180 / Math.PI;
      let c = mix([170, 130, 100], [215, 185, 155], t);
      if (B < 12 + (t - 0.5) * 20 && B > -30 && L > 20 && L < 160) c = mix([75, 35, 25], [110, 55, 35], t); // Cthulhu
      if (B > 60) c = mix(c, [200, 195, 190], clamp01((B - 60) / 20));
      return c;
    });
    spot(ctx, W, H, 25, 165, 22, blob('#f4ece4', 0.95));
    spot(ctx, W, H, 8, 192, 20, blob('#efe6dc', 0.85));
    spot(ctx, W, H, 22, 170, 14, blob('#fbf6f0', 0.9));
  } else if (st === 'charon') {
    fill(ctx, W, H, (x, y, z, lat) => {
      const c = mix([120, 116, 112], [170, 165, 160], fbm(x, y, z, 5, 2.5));
      return lat > 1.2 ? mix(c, [110, 55, 40], clamp01((lat - 1.2) * 3)) : c;
    });
    craters(ctx, W, H, r, 80, 0.2);
  }

  for (const p of pois) {
    if (p.paint) spot(ctx, W, H, p.lat, p.lon, p.size || 8, blob(p.paint, 0.9));
    if (p.crater) {
      const rd = p.crater * 57.3;
      spot(ctx, W, H, p.lat, p.lon, rd, crater(false));
      spot(ctx, W, H, p.lat, p.lon, rd * 0.15, blob('#e8e4dc', 0.7));
    }
  }
  return cv;
}

export function canvasTexture(cv) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Radiální profil prstenců: t ∈ ⟨0,1⟩ od vnitřního k vnějšímu okraji -> [r,g,b,a]
export function ringCanvas(kind, innerKm, outerKm) {
  const W = 2048, cv = document.createElement('canvas'); cv.width = W; cv.height = 4;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(W, 4), noise = makeNoise(hashStr(kind));
  for (let i = 0; i < W; i++) {
    const km = innerKm + (i / (W - 1)) * (outerKm - innerKm);
    const fine = noise(i * 0.35, 0.5, 0.5) * 0.5 + noise(i * 0.05, 3.1, 1.7) * 0.5;
    let c = [0, 0, 0], a = 0;
    if (kind === 'saturn') {
      if (km < 74658) { c = [120, 110, 100]; a = 0.04; } // D
      else if (km < 92000) { c = [150, 135, 115]; a = 0.18 + fine * 0.15; } // C
      else if (km < 117580) { c = [225, 205, 170]; a = 0.75 + fine * 0.25; } // B
      else if (km < 122170) { c = [90, 80, 70]; a = 0.06; } // Cassiniho dělení
      else if (km < 136775) { c = [205, 190, 160]; a = (Math.abs(km - 133590) < 170 ? 0.02 : 0.55 + fine * 0.2); } // A + Encke
      else if (Math.abs(km - 140180) < 250) { c = [220, 210, 190]; a = 0.6; } // F
    } else if (kind === 'uranus') {
      for (const [rk, w] of [[41837, 120], [42234, 120], [42571, 120], [44718, 200], [45661, 200], [47176, 150], [47627, 200], [48300, 300], [51149, 600]]) {
        if (Math.abs(km - rk) < w) { c = [140, 140, 150]; a = 0.55; }
      }
    } else if (kind === 'neptune') {
      for (const [rk, w] of [[41900, 900], [53200, 300], [62932, 250]]) if (Math.abs(km - rk) < w) { c = [130, 120, 120]; a = 0.35; }
    } else if (kind === 'jupiter') {
      c = [150, 120, 95]; a = 0.12 * fine + 0.05;
    }
    for (let j = 0; j < 4; j++) { const k = (j * W + i) * 4; img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = a * 255; }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

export function glowCanvas(inner = 'rgba(255,240,200,1)', mid = 'rgba(255,180,80,0.25)') {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const ctx = cv.getContext('2d'), g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, inner); g.addColorStop(0.15, mid); g.addColorStop(0.45, 'rgba(255,140,60,0.06)'); g.addColorStop(0.85, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return cv;
}

export function dotCanvas() {
  const S = 64, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const ctx = cv.getContext('2d'), g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return cv;
}
