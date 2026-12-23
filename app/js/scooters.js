// Scooter mode's data: live positions, and the day pattern built from recorded counts per ~250 m cell.
import {metres} from './util.js';
import {centre} from './grid.js';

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
let days = [[], [], []];                     // by day type: [{date, rows: [[minute, {cell: scooters}]]}]
const where = new Map();
export async function loadHistory(hoodOf) {
  const files = (await get('data/scooters/index.json')).slice(-28), next = [[], [], []];
  await Promise.all(files.map(async f => {
    const date = f.slice(0, 10), w = new Date(date + 'T12:00').getDay(), rows = await get('data/scooters/' + f);
    if (rows.length) next[w === 6 ? 1 : w === 0 ? 2 : 0].push({date, rows});
    for (const [, c] of rows) for (const k in c) if (!where.has(k)) { const pos = centre(k); where.set(k, {pos, hood: hoodOf(pos)}); }
  }));
  days = next;
}
// d is a kind of day (0 weekday, 1 Saturday, 2 Sunday) or one date
const of = d => typeof d === 'number' ? days[d] : days.flat().filter(x => x.date === d);
export const dates = () => days.flat().map(x => x.date);
export const recorded = d => of(d).length;
export const span = d => of(d).length ? [Math.min(...of(d).map(x => x.rows[0][0])), Math.max(...of(d).map(x => x.rows.at(-1)[0]))] : null;
function near(rows, min, slack) {
  let lo = 0, hi = rows.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m][0] < min) lo = m + 1; else hi = m; }
  const best = [rows[lo - 1], rows[lo]].filter(Boolean).sort((a, b) => Math.abs(a[0] - min) - Math.abs(b[0] - min))[0];
  return best && Math.abs(best[0] - min) <= slack ? best : null;
}
const sum = o => Object.values(o).reduce((n, v) => n + v, 0);
export function total(d, min) {
  const r = of(d).map(x => near(x.rows, min, 8)).filter(Boolean);
  return r.length ? r.reduce((n, x) => n + sum(x[1]), 0) / r.length : null;
}
// Scooters per cell at a minute, and the change over the hour before (null until an hour has been recorded).
export function frame(d, min) {
  const now = of(d).map(x => [near(x.rows, min, 8), near(x.rows, min - 60, 12)]).filter(x => x[0]);
  if (!now.length) return null;
  const cells = new Map(), put = (k, f, v) => { let c = cells.get(k); if (!c) cells.set(k, c = {n: 0, now: 0, was: 0, ...where.get(k)}); c[f] += v; };
  const pairs = now.filter(x => x[1]);
  for (const [a] of now) for (const k in a[1]) put(k, 'n', a[1][k] / now.length);
  for (const [a, b] of pairs) { for (const k in a[1]) put(k, 'now', a[1][k] / pairs.length); for (const k in b[1]) put(k, 'was', b[1][k] / pairs.length); }
  const list = [...cells.values()].map(c => ({...c, d: pairs.length ? c.now - c.was : null}));
  return {list, days: now.length, total: list.reduce((n, c) => n + c.n, 0), change: pairs.length > 0};
}
