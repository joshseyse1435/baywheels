// Staggered ~250 m cells. Recordings keep only how many scooters sat in each cell, never individual scooters.
const LAT = 37.70, LON = -122.52, DY = .0022, DX = .0028;
export function cell(lon, lat) {
  const r = Math.floor((lat - LAT) / DY);
  return r + '.' + Math.floor((lon - LON) / DX - (r % 2) / 2);
}
export function centre(id) {
  const [r, c] = id.split('.').map(Number);
  return [LON + (c + .5 + (r % 2) / 2) * DX, LAT + (r + .5) * DY];
}
export function count(scooters) {
  const o = {};
  for (const [lon, lat] of scooters) { const k = cell(lon, lat); o[k] = (o[k] || 0) + 1; }
  return o;
}
export function outline(id) {
  const [x, y] = centre(id), a = DX / 2, b = DY / 2;
  return [[[x - a, y - b], [x + a, y - b], [x + a, y + b], [x - a, y + b], [x - a, y - b]]];
}
export const allCells = () => Array.from({length: 64}, (_, r) => Array.from({length: 62}, (_, c) => r + '.' + c)).flat();
