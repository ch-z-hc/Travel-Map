import clipping from 'polygon-clipping';

export function provinceFeatures(cities) {
  const groups = new Map();
  for (const city of cities) {
    if (!city.properties.province || city.properties.adcode === '460300') continue;
    const name = city.properties.province;
    if (!groups.has(name)) groups.set(name, []);
    const geometry = city.geometry;
    groups.get(name).push(geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates);
  }
  return Array.from(groups, ([name, geometries]) => ({
    type: 'Feature', properties: { name },
    geometry: { type: 'MultiPolygon', coordinates: clipping.union(...geometries) },
  }));
}
