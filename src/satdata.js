// Čistá logika pro družice (bez three.js): CSV, kategorie, vlastníci, převody souřadnic.

// CSV z CelesTraku (hlavička + řádky, hodnoty případně v uvozovkách)
export function parseCSV(text) {
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  const [head, ...data] = rows;
  return data.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export const CATEGORIES = [
  { id: 'station', name: 'Vesmírné stanice', color: '#ffcf6e', on: true },
  { id: 'crew', name: 'Lodě (s posádkou i nákladní)', color: '#ff9a5a', on: true },
  { id: 'nav', name: 'Navigační (GPS, Galileo, GLONASS, BeiDou)', color: '#7dffb0', on: true },
  { id: 'weather', name: 'Meteorologické', color: '#6fd3ff', on: true },
  { id: 'earth', name: 'Pozorování Země', color: '#9be36a', on: true },
  { id: 'science', name: 'Vědecké', color: '#d79bff', on: true },
  { id: 'geo', name: 'Geostacionární komunikační', color: '#ff7ab8', on: true },
  { id: 'starlink', name: 'Starlink', color: '#8fa3c8', on: false },
  { id: 'oneweb', name: 'OneWeb', color: '#a8b8a0', on: false },
  { id: 'kuiper', name: 'Amazon Kuiper', color: '#e0b080', on: false },
  { id: 'other', name: 'Ostatní', color: '#c9d2e0', on: true },
];

const CREW = /\b(DRAGON|CREW DRAGON|SOYUZ-MS|PROGRESS-MS|SHENZHOU|TIANZHOU|CYGNUS|HTV|STARLINER|DREAM CHASER)\b/;
const STATION = /^(ISS \(ZARYA\)|CSS \(TIANHE\))$/;

// groups: { station: Set, nav: Set, ... } z menších skupin CelesTraku (NORAD čísla)
export function categorize(name, norad, groups = {}) {
  if (/^STARLINK/.test(name)) return 'starlink';
  if (/^ONEWEB/.test(name)) return 'oneweb';
  if (/^KUIPER/.test(name)) return 'kuiper';
  if (STATION.test(name)) return 'station';
  if (CREW.test(name)) return 'crew';
  for (const id of ['station', 'nav', 'weather', 'earth', 'science', 'geo']) if (groups[id]?.has(norad)) return id;
  return 'other';
}

// Kódy vlastníků ze SATCAT (CelesTrak) -> české názvy
export const OWNERS = {
  US: 'USA', PRC: 'Čína', CIS: 'Rusko', ESA: 'ESA (Evropa)', JPN: 'Japonsko', IND: 'Indie', FR: 'Francie', UK: 'Velká Británie',
  GER: 'Německo', IT: 'Itálie', CA: 'Kanada', SKOR: 'Jižní Korea', NKOR: 'Severní Korea', ISS: 'ISS (mezinárodní)', EUME: 'EUMETSAT',
  EUTE: 'Eutelsat', SES: 'SES', ITSO: 'Intelsat', GLOB: 'Globalstar', ORB: 'ORBCOMM', ISRA: 'Izrael', IRAN: 'Írán', BRAZ: 'Brazílie',
  ARGN: 'Argentina', AUS: 'Austrálie', SPN: 'Španělsko', LUXE: 'Lucembursko', NOR: 'Norsko', FIN: 'Finsko', TURK: 'Turecko', UAE: 'SAE',
  SAUD: 'Saúdská Arábie', TWN: 'Tchaj-wan', INDO: 'Indonésie', MEX: 'Mexiko', THAI: 'Thajsko', CZE: 'Česko', POL: 'Polsko', NETH: 'Nizozemsko',
  SWED: 'Švédsko', DEN: 'Dánsko', SWTZ: 'Švýcarsko', AB: 'Arabsat', NZ: 'Nový Zéland', SING: 'Singapur', KAZ: 'Kazachstán', PAKI: 'Pákistán',
  EGYP: 'Egypt', ALG: 'Alžírsko', NIG: 'Nigérie', SAFR: 'Jihoafrická republika', VTNM: 'Vietnam', PHIL: 'Filipíny', MALA: 'Malajsie', UKR: 'Ukrajina',
  BEL: 'Belgie', AUT: 'Rakousko', GREC: 'Řecko', POR: 'Portugalsko', CHLE: 'Chile', PER: 'Peru', COL: 'Kolumbie', BOL: 'Bolívie', QAT: 'Katar',
};
export const ownerName = (code) => OWNERS[code] || code || 'neznámý';

// SATCAT kódy míst startu -> název kosmodromu
export const LAUNCH_SITES = {
  AFETR: 'Mys Canaveral / Kennedyho středisko (USA)', AFWTR: 'Vandenberg (USA)', WLPIS: 'Wallops (USA)', KODAK: 'Kodiak (USA)',
  TYMSC: 'Bajkonur (Kazachstán)', PKMTR: 'Pleseck (Rusko)', KYMSC: 'Kapustin Jar (Rusko)', VOSTO: 'Vostočnyj (Rusko)',
  FRGUI: 'Kourou (Francouzská Guyana)', JSC: 'Ťiou-čchüan (Čína)', TSC: 'Tchaj-jüan (Čína)', XSC: 'Si-čchang (Čína)', WSC: 'Wen-čchang (Čína)',
  SRILR: 'Šríharikota (Indie)', TNSTA: 'Tanegašima (Japonsko)', KSCUT: 'Učinoura (Japonsko)', NSC: 'Naro (Jižní Korea)',
  SEMLS: 'Semnán (Írán)', YAVNE: 'Palmachim (Izrael)', RLLB: 'Mahia, Rocket Lab (Nový Zéland)', ALCLC: 'Alcântara (Brazílie)', WOMRA: 'Woomera (Austrálie)',
};

// ECEF (x k nultému poledníku, z k severu) -> lokální souřadnice tělesa v aplikaci (stejné jako latLonToLocal)
export const ecefToLocal = (x, y, z) => [x, z, -y];

// je uložená kopie dat ještě čerstvá? (CelesTrak data obnovuje po 2 hodinách)
export const isFresh = (fetchedMs, nowMs, maxAgeMs = 2 * 3600e3) => Number.isFinite(fetchedMs) && nowMs - fetchedMs < maxAgeMs;

// zeměpisná šířka/délka z ECEF (sférické přiblížení, stačí pro zobrazení)
export function ecefToLatLon(x, y, z) {
  return [Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI, Math.atan2(y, x) * 180 / Math.PI];
}
