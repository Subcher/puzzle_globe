// Sanity check of public/provinces.json: `npm test`
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { feature } from 'topojson-client';
import { geoContains, geoArea } from 'd3-geo';

const topo = JSON.parse(fs.readFileSync('public/provinces.json', 'utf8'));
const provinces = feature(topo, topo.objects[Object.keys(topo.objects)[0]]).features;

test('every province has a name, a country and an inner point', () => {
  assert.ok(provinces.length > 2000);
  const bad = provinces.filter(({ properties: { c, n, x, y } }) => !c || !n || !Number.isFinite(x) || !Number.isFinite(y));
  assert.deepEqual(bad, []);
  // a few thin atolls (rings ~200 m wide) lose their inner point to quantization; that is fine
  const outside = provinces.filter((f) => !geoContains(f, [f.properties.x, f.properties.y]));
  assert.ok(outside.length < 5, outside.map((f) => f.properties.n).join());
});

test('rings use d3 winding (a province is smaller than a hemisphere)', () => {
  const inverted = provinces.filter((f) => geoArea(f) > 2 * Math.PI);
  assert.deepEqual(inverted.map((f) => f.properties.n), []);
});
