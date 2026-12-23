// Where in the city is there nothing to ride within about a five-minute walk?
import {allCells, centre, outline} from './grid.js';
const REACH = 350, KX = 88000 / REACH, KY = 111000 / REACH;       // metres in a straight line; ~5 min on real streets
let cells;
export function gapCells(hoodOf) {
  return cells ??= allCells().map(id => ({id, pos: centre(id)})).map(c => ({...c, hood: hoodOf(c.pos)})).filter(c => c.hood != null).map(c => ({...c, ring: outline(c.id)}));
}
const reach = pts => {
  const box = new Map(), key = (x, y) => x + ',' + y;
  for (const [x, y] of pts) { const k = key(Math.floor(x * KX), Math.floor(y * KY)); if (!box.has(k)) box.set(k, []); box.get(k).push([x * KX, y * KY]); }
  return ([x, y]) => { const a = x * KX, b = y * KY, i = Math.floor(a), j = Math.floor(b);
    for (let u = i - 1; u <= i + 1; u++) for (let v = j - 1; v <= j + 1; v++) if (box.get(key(u, v))?.some(p => (p[0] - a) ** 2 + (p[1] - b) ** 2 <= 1)) return true; return false; };
};
// bikes, scooters: lists of [lon, lat]. Each cell becomes 'none', 'bike', 'scoot' or 'both'.
export function gaps(list, bikes, scooters) {
  const b = reach(bikes), s = reach(scooters);
  return list.map(c => { const x = b(c.pos), y = s(c.pos); return x && y ? 'both' : x ? 'bike' : y ? 'scoot' : 'none'; });
}
