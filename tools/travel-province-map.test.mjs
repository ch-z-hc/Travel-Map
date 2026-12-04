import fs from 'node:fs/promises';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import clipping from 'polygon-clipping';

const root = path.resolve(import.meta.dirname, '..');
const source = await fs.readFile(path.join(root, 'media/china-cities.json'), 'utf8');
const cities = JSON.parse(source);
const provinces = JSON.parse(await fs.readFile(path.join(root, 'media/china-provinces.json'), 'utf8'));
const page = await fs.readFile(path.join(root, 'index.html'), 'utf8');
const visited = new Set(Array.from(page.matchAll(/data-ad="(\d+)"/g), m => m[1]));
assert.equal(provinces.sourceSha256, createHash('sha256').update(source).digest('hex'));
assert.equal(provinces.features.length, 34);
for (const city of cities.features.filter(f => visited.has(f.properties.adcode))) {
  const province = provinces.features.find(f => f.properties.name === city.properties.province);
  assert.ok(province, city.properties.name);
  assert.deepEqual(clipping.difference(city.geometry.coordinates, province.geometry.coordinates), [], city.properties.name);
}
const legacy = JSON.parse(await fs.readFile(path.join(root, 'media/china.json'), 'utf8'));
const xuzhou = cities.features.find(f => f.properties.adcode === '320300');
const jiangsu = legacy.features.find(f => f.properties.name === '江苏省');
assert.ok(clipping.difference(xuzhou.geometry.coordinates, jiangsu.geometry.coordinates).length > 0);
console.log(`All ${visited.size} visited cities match derived province geometry; legacy Xuzhou mismatch reproduced.`);

// Check that a detached area stays selectable and the surrounding region keeps its hole.
const window = {};
runInNewContext(await fs.readFile(path.join(root, 'media/travel-overview.js'), 'utf8'), { window });
const feature = (collection, code) => collection.features.find(f => f.properties.adcode === code);
const polygons = geometry => geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
const overview = window.travelOverview.cities;
for (const [id, surrounding] of [['659005', '654300'], ['659009', '653200']]) {
  const full = feature(cities, id);
  const simplified = feature(overview, id).geometry;
  const neighbor = feature(overview, surrounding).geometry;
  assert.equal(polygons(simplified).length, polygons(full.geometry).length, full.properties.name);
  for (const part of polygons(full.geometry)) {
    assert.ok(clipping.intersection(part, polygons(simplified)).length, full.properties.name);
  }
  assert.deepEqual(clipping.intersection(polygons(simplified), polygons(neighbor)), [], full.properties.name);
}
