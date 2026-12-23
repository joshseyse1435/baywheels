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
