import fs from 'node:fs/promises';
import path from 'node:path';
import clipping from 'polygon-clipping';

const root = path.resolve(import.meta.dirname, '..');
const country = JSON.parse(await fs.readFile(path.join(root, 'media/china.json'), 'utf8'));
const whole = new Set([110000, 120000, 310000, 500000, 710000, 810000, 820000]);
const isRegion = f => /^\d{6}$/.test(String(f.properties.adcode));
const provinces = country.features.filter(isRegion);
const groups = new Array(provinces.length);
let next = 0;

// Municipalities and special administrative regions remain one selectable area.
async function worker() {
  while (next < provinces.length) {
    const index = next++;
    const province = provinces[index];
    const p = province.properties;
    let features = [province];
    if (!whole.has(p.adcode)) {
      const url = `https://geo.datav.aliyun.com/areas_v3/bound/${p.adcode}_full.json`;
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      features = (await response.json()).features;
      if (!features?.length) throw new Error(`Empty province: ${p.name}`);
    }
    groups[index] = features.filter(f => f.properties.adcode).map(f => ({
      type: 'Feature',
      properties: {
        adcode: String(f.properties.adcode),
        name: f.properties.name,
        province: p.name,
        cp: f.properties.cp || f.properties.centroid || f.properties.center,
      },
      geometry: { type: 'MultiPolygon', coordinates: clipping.union(
        ...(f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)) },
    }));
  }
}
await Promise.all(Array.from({ length: 5 }, worker));
const features = groups.flat();
const ids = features.map(f => f.properties.adcode);
if (new Set(ids).size !== ids.length) throw new Error('Duplicate administrative code');
const islands = country.features.filter(f => !isRegion(f)).map(f => ({
  ...f, properties: { name: '南海诸岛', adcode: 'islands' },
}));
const output = {
  type: 'FeatureCollection',
  source: 'https://datav.aliyun.com/portal/school/atlas/atlas_aigc',
  dataVersion: 'areas_v3 (2021-05)',
  features: [...features, ...islands],
};
await fs.writeFile(path.join(root, 'media/china-cities.json'), JSON.stringify(output));
console.log(`Generated ${features.length} regions; ${islands.length} island features`);
await import('./travel-province-map.mjs');
