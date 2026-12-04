import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { provinceFeatures } from './travel-boundaries.mjs';

const root = path.resolve(import.meta.dirname, '..');
const source = await fs.readFile(path.join(root, 'media/china-cities.json'), 'utf8');
const cities = JSON.parse(source);
const features = provinceFeatures(cities.features);
const output = JSON.stringify({
  type: 'FeatureCollection', source: 'china-cities.json',
  sourceSha256: createHash('sha256').update(source).digest('hex'), features,
});
const target = path.join(root, 'media/china-provinces.json');
if (process.argv.includes('--check')) {
  if (await fs.readFile(target, 'utf8') !== output) throw new Error('Province outlines need regeneration');
} else {
  await fs.writeFile(target, output);
}
console.log(`${features.length} province outlines derived from the same city boundaries`);
await import('./travel-overview.mjs');
