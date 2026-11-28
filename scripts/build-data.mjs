// Turns the raw GADM files in states/ (~800 MB) into one small TopoJSON for the browser.
// Run after changing states/: `npm run data` (needs `git lfs pull` first).
import fs from 'node:fs';
import path from 'node:path';
import mapshaper from 'mapshaper';
import countries from 'i18n-iso-countries';
import fr from 'i18n-iso-countries/langs/fr.json' with { type: 'json' };

countries.registerLocale(fr);
// GADM codes outside ISO 3166
const EXTRA = { XAD: 'Akrotiri et Dhekelia', XCL: 'Île Clipperton', XKO: 'Kosovo', ZNC: 'Chypre du Nord', XPI: 'Îles Paracels', XSP: 'Îles Spratleys' };

const SRC = 'states';
const OUT = 'public/provinces.json';

const byName = new Map(); // "country|province" -> feature
const flags = {};
const parts = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
for (const file of fs.readdirSync(SRC).filter((f) => f.endsWith('.json'))) {
  const raw = JSON.parse(fs.readFileSync(path.join(SRC, file), 'utf8').replace(/^﻿/, ''));
  if (!Array.isArray(raw.features)) throw new Error(`${file} is not a FeatureCollection (LFS pointer? run git lfs pull)`);
  const iso3 = raw.name?.match(/gadm41_([A-Z]{3})_/)?.[1];
  const country = EXTRA[iso3] || countries.getName(iso3, 'fr');
  if (!country) throw new Error(`${file}: unknown country code ${iso3}`);
  // Simplify country by country: one 800 MB merge does not fit in memory.
  const out = await mapshaper.applyCommands('-i in.json -simplify interval=1500 keep-shapes -o out.json precision=0.001', { 'in.json': raw });
  for (const f of JSON.parse(out['out.json']).features) {
    const p = f.properties;
    if (!f.geometry) { console.warn(`${file}: ${p.Name_1} lost its geometry, skipped`); continue; }
    const n = p.Name_1 || country;
    const prev = byName.get(`${country}|${n}`);
    // a few provinces (Xinjiang, Uttarakhand...) come split in several features: merge them.
    // Not with mapshaper -dissolve: it rebuilds topology and erases tiny shapes like the Vatican.
    if (prev) prev.geometry = { type: 'MultiPolygon', coordinates: [...parts(prev.geometry), ...parts(f.geometry)] };
    else byName.set(`${country}|${n}`, { type: 'Feature', geometry: f.geometry, properties: { c: country, n } });
  }
  if (raw.flag) flags[country] = raw.flag;
  process.stdout.write('.');
}

// innerX/innerY = a point guaranteed inside the polygon (bbox centers fall outside crescents and archipelagos).
const out = await mapshaper.applyCommands(
  '-i all.json -each "x=+this.innerX.toFixed(3), y=+this.innerY.toFixed(3)" -o out.json format=topojson quantization=100000',
  { 'all.json': { type: 'FeatureCollection', features: [...byName.values()] } },
);
const topo = JSON.parse(out['out.json']);
topo.flags = flags;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(topo));
console.log(`\n${topo.objects.all.geometries.length} provinces, ${Object.keys(flags).length} countries -> ${OUT} (${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB)`);
