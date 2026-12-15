import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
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
const overview = {
  bounds,
  cities: { type: 'FeatureCollection', features: simplified.concat(source.features.filter(isInset)) },
  provinces: { type: 'FeatureCollection', features: provinces },
};

// Store a shared vertex once. Along adjacent borders the index deltas are mostly 1 or -1.
function pack(data) {
  const ids = new Map(), vertices = [];
  let x = 0, y = 0;
  function vertex([lon, lat]) {
    const key = lon + ',' + lat;
    if (ids.has(key)) return ids.get(key);
    const id = ids.size;
    ids.set(key, id);
    const u = Math.round(lon * 1e4), v = Math.round(lat * 1e4);
    if (u / 1e4 === lon && v / 1e4 === lat) {
      vertices.push(u - x, v - y);
      x = u;
      y = v;
    } else {
      // Insets and a few intersections require the full precision of the source.
      vertices.push([lon, lat]);
    }
    return id;
  }
  function ring(points) {
    let previous = 0;
    return points.map(point => {
      const id = vertex(point), delta = id - previous;
      previous = id;
      return delta;
    });
  }
  for (const { geometry: g } of [...data.cities.features, ...data.provinces.features]) {
    g.coordinates = g.type === 'Polygon' ? g.coordinates.map(ring) : g.coordinates.map(p => p.map(ring));
  }
  return { data, vertices };
}

// Included in the generated asset, which still exposes the same GeoJSON object.
function unpack({ data, vertices }) {
  const points = [];
  let x = 0, y = 0;
  for (let i = 0; i < vertices.length; i++) {
    const value = vertices[i];
    if (Array.isArray(value)) points.push(value);
    else {
      x += value;
      y += vertices[++i];
      points.push([x / 1e4, y / 1e4]);
    }
  }
  function ring(deltas) {
    let index = 0;
    return deltas.map(delta => points[index += delta]);
  }
  for (const { geometry: g } of [...data.cities.features, ...data.provinces.features]) {
    g.coordinates = g.type === 'Polygon' ? g.coordinates.map(ring) : g.coordinates.map(p => p.map(ring));
  }
  return data;
}
const decoder = unpack.toString().replaceAll('\r\n', '\n');
const output = 'window.travelOverview = (' + decoder + ')(' + JSON.stringify(pack(structuredClone(overview))) + ');\n';
const window = {};
runInNewContext(output, { window });
assert.deepEqual(structuredClone(window.travelOverview), overview);
const target = path.join(media, 'travel-overview.js');
if (process.argv.includes('--check')) {
  if ((await fs.readFile(target, 'utf8')).replaceAll('\r\n', '\n') !== output) throw new Error('Travel overview needs regeneration');
} else {
  await fs.writeFile(target, output);
}
console.log(`Travel overview: ${simplified.length} regions, ${provinces.length} provinces`);
