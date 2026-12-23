// Scooter mode's data: live positions, and the day pattern built from recorded counts per ~250 m cell.
import {metres} from './util.js';
import {centre} from './grid.js';
import {recordings, near} from './history.js';

const get = async u => { const r = await fetch(u, {cache: 'no-store'}); if (!r.ok) throw new Error(r.status); return r.json(); };
const MILE = 1609.34;
export const miles = s => s.range / MILE;
export const level = s => miles(s) < 3 ? 'empty' : miles(s) < 10 ? 'low' : 'ok';

export function hoodFinder(features) {
  const shapes = features.map((f, i) => {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates, xs = polys.flat(2);
    return {i, polys, box: [Math.min(...xs.map(p => p[0])), Math.min(...xs.map(p => p[1])), Math.max(...xs.map(p => p[0])), Math.max(...xs.map(p => p[1]))]};
  });
  const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  return ([x, y]) => shapes.find(s => x >= s.box[0] && x <= s.box[2] && y >= s.box[1] && y <= s.box[3] && s.polys.some(p => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h))))?.i ?? null;
}

export async function liveScooters(hoodOf) {
  const d = await get('/api/scooters');
  return {at: d.at, list: d.scooters.map(([lon, lat, range]) => ({pos: [lon, lat], range, hood: hoodOf([lon, lat])}))};
}
// The feed has no lasting ids, so "the same scooter" after a refresh is the one still standing on the spot.
export const same = (list, s) => list.map(x => [metres(x.pos, s.pos), x]).sort((a, b) => a[0] - b[0]).find(x => x[0] < 12)?.[1];

// ---------- recorded days ----------
// GitHub records these around the clock (.github/workflows/record.yml) on the repo's recordings branch. Rows are [minute, {cell: scooters}].
export const REPO = 'joshseyse1435/baywheels';
const places = new Map(); let hoodOf = () => null;
const where = k => { let p = places.get(k); if (!p) { const pos = centre(k); places.set(k, p = {pos, hood: hoodOf(pos)}); } return p; };
export const useHoods = f => { hoodOf = f; };
export const scootLog = recordings(`https://raw.githubusercontent.com/${REPO}/recordings/scooters/`, rows => ({sums: rows.map(r => [r[0], Object.values(r[1]).reduce((n, v) => n + v, 0)])}));
export function total(d, min) {
  const r = scootLog.of(d).map(x => near(x.sums, min, 15)).filter(Boolean);
  return r.length ? r.reduce((n, x) => n + x[1], 0) / r.length : null;
}
// Scooters per cell at a minute, and the change over the hour before (null until an hour has been recorded).
export function frame(d, min) {
  const now = scootLog.of(d).map(x => [near(x.rows, min, 15), near(x.rows, min - 60, 15)]).filter(x => x[0]);
  if (!now.length) return null;
  const cells = new Map(), put = (k, f, v) => { let c = cells.get(k); if (!c) cells.set(k, c = {n: 0, now: 0, was: 0, ...where(k)}); c[f] += v; };
  const pairs = now.filter(x => x[1]);
  for (const [a] of now) for (const k in a[1]) put(k, 'n', a[1][k] / now.length);
  for (const [a, b] of pairs) { for (const k in a[1]) put(k, 'now', a[1][k] / pairs.length); for (const k in b[1]) put(k, 'was', b[1][k] / pairs.length); }
  const list = [...cells.values()].map(c => ({...c, d: pairs.length ? c.now - c.was : null}));
  return {list, days: now.length, total: list.reduce((n, c) => n + c.n, 0), change: pairs.length > 0};
}
