import fs from 'node:fs/promises';
import path from 'node:path';
import mapshaper from 'mapshaper';
import { provinceFeatures } from './travel-boundaries.mjs';

const media = path.resolve(import.meta.dirname, '../media');
const source = JSON.parse(await fs.readFile(path.join(media, 'china-cities.json'), 'utf8'));
const isInset = f => ['460300', 'islands'].includes(f.properties.adcode);
const cities = source.features.filter(f => !isInset(f));

// Simplify shared edges once. Keep the original inset and load the full mainland for close views.
const files = await mapshaper.applyCommands(
  [
    '-i cities.json -clean snap-interval=0.0002 gap-fill-area=0.01km2',
    // keep-shapes protects one polygon per feature. Give each detached part that protection.
    '-explode -simplify dp interval=2km keep-shapes',
    '-dissolve adcode copy-fields=name,province,cp',
    '-o overview.json format=geojson precision=0.0001',
  ].join(' '),
  { 'cities.json': JSON.stringify({ type: 'FeatureCollection', features: cities }) }
);
const simplified = JSON.parse(files['overview.json']).features;
if (cities.length !== simplified.length || simplified.some((f, i) =>
  !f.geometry || f.properties.adcode !== cities[i].properties.adcode)) {
  throw new Error('A selectable region was lost during simplification');
}
const provinces = provinceFeatures(simplified);
const bounds = [[Infinity, Infinity], [-Infinity, -Infinity]];
for (const city of cities) {
  const { type, coordinates } = city.geometry;
  const polygons = type === 'Polygon' ? [coordinates] : coordinates;
  for (const polygon of polygons) for (const ring of polygon) for (const [lon, lat] of ring) {
    bounds[0][0] = Math.min(bounds[0][0], lon);
    bounds[0][1] = Math.min(bounds[0][1], lat);
    bounds[1][0] = Math.max(bounds[1][0], lon);
    bounds[1][1] = Math.max(bounds[1][1], lat);
  }
}
const output = 'window.travelOverview = ' + JSON.stringify({
  bounds,
  cities: { type: 'FeatureCollection', features: simplified.concat(source.features.filter(isInset)) },
  provinces: { type: 'FeatureCollection', features: provinces },
}) + ';\n';
const target = path.join(media, 'travel-overview.js');
if (process.argv.includes('--check')) {
  if (await fs.readFile(target, 'utf8') !== output) throw new Error('Travel overview needs regeneration');
} else {
  await fs.writeFile(target, output);
}
console.log(`Travel overview: ${simplified.length} regions, ${provinces.length} provinces`);
