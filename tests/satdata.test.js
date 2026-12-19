import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, categorize, ownerName, ecefToLocal, ecefToLatLon, isFresh, CATEGORIES } from '../src/satdata.js';
import { latLonToLocal } from '../src/astro.js';
import { SPACEPORTS } from '../src/data/spaceports.js';

test('CSV: uvozovky, čárky uvnitř hodnot a konce řádků CRLF', () => {
  const rows = parseCSV('OBJECT_NAME,NORAD_CAT_ID\r\n"ISS (ZARYA)",25544\r\n"A, ""B""",1\r\n');
  assert.deepEqual(rows, [{ OBJECT_NAME: 'ISS (ZARYA)', NORAD_CAT_ID: '25544' }, { OBJECT_NAME: 'A, "B"', NORAD_CAT_ID: '1' }]);
});

test('kategorie podle názvu a skupin CelesTraku', () => {
  assert.equal(categorize('STARLINK-1007', 44713), 'starlink');
  assert.equal(categorize('ONEWEB-0012', 44057), 'oneweb');
  assert.equal(categorize('ISS (ZARYA)', 25544), 'station');
  assert.equal(categorize('CSS (TIANHE)', 48274), 'station');
  assert.equal(categorize('SOYUZ-MS 27', 63204), 'crew');
  assert.equal(categorize('CREW DRAGON 11', 1), 'crew');
  assert.equal(categorize('GPS BIIF-1', 36585, { nav: new Set([36585]) }), 'nav');
  assert.equal(categorize('NAUKA', 49044, { station: new Set([49044]) }), 'station');
  assert.equal(categorize('NEZNÁMÁ', 1, {}), 'other');
  for (const id of ['station', 'crew', 'nav', 'weather', 'earth', 'science', 'geo', 'starlink', 'oneweb', 'kuiper', 'other']) {
    assert.ok(CATEGORIES.some((c) => c.id === id), id);
  }
});

test('vlastníci: známé kódy přeložené, neznámé ponechané', () => {
  assert.equal(ownerName('PRC'), 'Čína');
  assert.equal(ownerName('XYZ'), 'XYZ');
  assert.equal(ownerName(''), 'neznámý');
});

test('ECEF -> lokální souřadnice sedí s latLonToLocal', () => {
  for (const [la, lo] of [[0, 0], [50.08, 14.42], [-33.9, 151.2], [89, -120]]) {
    const r = la * Math.PI / 180, o = lo * Math.PI / 180;
    const e = [Math.cos(r) * Math.cos(o), Math.cos(r) * Math.sin(o), Math.sin(r)];
    const a = ecefToLocal(...e), b = latLonToLocal(la, lo);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-9, `${la},${lo}`);
    const [la2, lo2] = ecefToLatLon(...e);
    assert.ok(Math.abs(la2 - la) < 1e-9 && Math.abs(lo2 - lo) < 1e-9);
  }
});

test('mezipaměť dat platí 2 hodiny', () => {
  const t = Date.parse('2026-12-19T12:00:00Z');
  assert.equal(isFresh(t, t + 119 * 60e3), true);
  assert.equal(isFresh(t, t + 121 * 60e3), false);
  assert.equal(isFresh(NaN, t), false);
});

test('kosmodromy mají platné souřadnice a nejsou zdvojené', () => {
  const names = new Set();
  for (const s of SPACEPORTS) {
    assert.ok(Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180, s.name);
    assert.ok(s.desc && s.country, s.name);
    assert.ok(!names.has(s.name), s.name); names.add(s.name);
  }
});
