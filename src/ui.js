// Panely rozhraní: seznam těles, informační panel, formátování hodnot.
import * as A from './astro.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const fmtNum = (x, dig = 0) => x.toLocaleString('cs-CZ', { maximumFractionDigits: dig, minimumFractionDigits: dig });

export function fmtDist(au) {
  const km = au * A.AU_KM, ly = au / A.LY_AU;
  if (km < 1e6) return `${fmtNum(km)} km`;
  if (au < 0.05) return `${fmtNum(km / 1e6, 2)} mil. km`;
  if (au < 2000) return `${fmtNum(au, au < 10 ? 3 : 1)} AU · ${fmtNum(km / 1e6)} mil. km`;
  if (ly < 0.5) return `${fmtNum(au)} AU · ${fmtNum(ly, 3)} ly`;
  if (ly < 1e4) return `${fmtNum(ly, ly < 10 ? 2 : 0)} světelných let`;
  if (ly < 1e6) return `${fmtNum(ly / 1000, 1)} tisíc světelných let`;
  return `${fmtNum(ly / 1e6, 2)} milionu světelných let`;
}

export function fmtLight(au) {
  const s = (au * A.AU_KM) / 299792.458;
  if (s < 60) return `${fmtNum(s, 2)} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
  if (s < 86400 * 3) return `${fmtNum(s / 3600, 1)} h`;
  if (s < 86400 * 365 * 2) return `${fmtNum(s / 86400, 1)} dne`;
  return `${fmtNum(s / 86400 / 365.25, 1)} let`;
}

export function buildTree(groups, onPick) {
  const tree = $('tree');
  tree.innerHTML = '';
  const rows = [];
  for (const g of groups) {
    const h = document.createElement('div'); h.className = 'grp'; h.textContent = g.title; tree.appendChild(h);
    for (const ent of g.items) addRow(tree, ent);
  }
  function addRow(parent, ent) {
    const row = document.createElement('div'); row.className = 'item';
    row.innerHTML = `<span class="chip" style="background:${ent.color};color:${ent.color}"></span><span class="nm">${esc(ent.name)}</span>`;
    row.dataset.id = ent.id;
    row.onclick = () => onPick(ent);
    parent.appendChild(row);
    rows.push({ row, ent });
    const kids = ent.children?.filter((c) => c.kind === 'moon') || [];
    if (kids.length) {
      const tog = document.createElement('span'); tog.className = 'tog';
      tog.textContent = `${kids.length} ▸`;
      row.appendChild(tog);
      const sub = document.createElement('div'); sub.className = 'sub closed';
      parent.appendChild(sub);
      tog.onclick = (e) => { e.stopPropagation(); sub.classList.toggle('closed'); tog.textContent = `${kids.length} ${sub.classList.contains('closed') ? '▸' : '▾'}`; };
      for (const k of kids) addRow(sub, k);
      row.sub = sub; row.tog = tog;
    }
  }
  $('search').oninput = (e) => {
    const q = e.target.value.trim().toLowerCase();
    for (const { row, ent } of rows) {
      const hit = !q || ent.name.toLowerCase().includes(q);
      row.style.display = hit ? '' : 'none';
      if (q && hit && row.parentElement.classList.contains('sub')) row.parentElement.classList.remove('closed');
    }
  };
  return {
    highlight(id) {
      for (const { row, ent } of rows) {
        row.classList.toggle('sel', ent.id === id);
        if (ent.id === id && row.parentElement.classList.contains('sub')) row.parentElement.classList.remove('closed');
      }
    },
  };
}

// Informační panel. live() vrací pole [popisek, hodnota] přepočítávané za běhu.
export function createInfoPanel({ onFly, onPoi, onPick, onJump, onClose }) {
  const panel = $('info'), body = $('info-body');
  let current = null, liveTable = null, poiSel = null;
  $('info-close').onclick = onClose;

  function show(ent, info) {
    current = ent; poiSel = null;
    panel.hidden = false;
    const facts = (info.facts || []).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
    const pois = info.pois || [];
    const moons = info.moons || [];
    body.innerHTML = `
      <h1><span class="chip" style="background:${ent.color};color:${ent.color}"></span>${esc(ent.name)}</h1>
      <div class="type">${esc(info.type || '')}</div>
      <div class="actions">
        <button data-a="fly">🔭 Přiblížit</button>
        ${info.jumpTo ? `<button data-a="jump">⏩ Přeskočit na ${new Date(info.jumpTo).getFullYear()}</button>` : ''}
        ${(info.actions || []).map(([label], i) => `<button data-x="${i}">${esc(label)}</button>`).join('')}
      </div>
      <table class="live"></table>
      ${facts ? `<table>${facts}</table>` : ''}
      <p>${esc(info.desc || '')}</p>
      ${moons.length ? `<h3>Měsíce v modelu (${moons.length})</h3><div class="moons">${moons.map((m) => `<button data-moon="${m.id}" style="margin:2px">${esc(m.name)}</button>`).join('')}</div>` : ''}
      ${pois.length ? `<h3>Zajímavá místa</h3>${pois.map((p, i) => `<div class="poi-item" data-poi="${i}"><b>📍 ${esc(p.name)}</b><div>${esc(p.desc)}</div></div>`).join('')}` : ''}
    `;
    liveTable = body.querySelector('table.live');
    body.querySelector('[data-a=fly]').onclick = () => onFly(ent);
    const j = body.querySelector('[data-a=jump]'); if (j) j.onclick = () => onJump(info.jumpTo);
    body.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => info.actions[+b.dataset.x][1](); });
    body.querySelectorAll('[data-moon]').forEach((b) => { b.onclick = () => onPick(moons.find((m) => m.id === b.dataset.moon)); });
    body.querySelectorAll('[data-poi]').forEach((el) => { el.onclick = () => selectPoi(+el.dataset.poi, true); });
    current.info = info;
    updateLive();
  }

  function selectPoi(i, fly) {
    poiSel = i;
    body.querySelectorAll('[data-poi]').forEach((el) => el.classList.toggle('sel', +el.dataset.poi === i));
    const el = body.querySelector(`[data-poi="${i}"]`);
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (fly) onPoi(current, current.info.pois[i]);
  }

  function updateLive() {
    if (!current || !liveTable || !current.info.live) return;
    liveTable.innerHTML = current.info.live().map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
  }

  return {
    show, updateLive, selectPoi,
    hide() { panel.hidden = true; current = null; },
    get current() { return current; },
  };
}
