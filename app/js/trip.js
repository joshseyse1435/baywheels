// "Get me there": compares a Lyft e-bike, a classic bike and a Lime scooter, door to door, on real streets with real hills.
import {metres, walkMin} from './util.js';
import {forecast} from './forecast.js';
import {miles} from './scooters.js';

const ROUTER = 'https://valhalla1.openstreetmap.de/route';                 // FOSSGIS's free server: one request a second
const PRICES = 'https://gbfs.lyft.com/gbfs/2.3/bay/en/system_pricing_plans.json';
// Metres a minute on the route. Bikes: fitted to San Francisco rides, Oct 2026. Scooters: assumed a little under e-bikes.
const SPEED = {ebike: 290, classic: 210, scooter: 260}, FT = 3.281;
const price = {ebike: [1, .49], classic: [1, .19], scooter: [1, .55]};     // unlock, per minute; Lyft's are refreshed from its feed
let priced;
const prices = () => priced ??= fetch(PRICES).then(r => r.json()).then(d => {
  for (const p of d.data.plans) { const k = {EBIKE_SINGLE_RIDE: 'ebike', BIKE_SINGLE_RIDE: 'classic'}[p.plan_id], rate = p.per_min_pricing?.[0]?.rate; if (k && rate != null) price[k] = [+p.price, rate]; }
}).catch(() => { priced = null; });

function decode(str) {
  const out = []; let i = 0, lat = 0, lon = 0;
  const next = () => { let r = 0, s = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < str.length) { lat += next(); lon += next(); out.push([lon / 1e6, lat / 1e6]); }
  return out;
}
export function hills(el, step) {                                          // metres in, feet and percent out
  const s = el.map((_, i) => { const w = el.slice(Math.max(0, i - 1), i + 2); return w.reduce((a, b) => a + b, 0) / w.length; });
  let climb = 0, steep = 0;
  for (let i = 1; i < s.length; i++) climb += Math.max(0, s[i] - s[i - 1]);
  const k = Math.max(1, Math.round(100 / step));
  for (let i = k; i < s.length; i++) steep = Math.max(steep, (s[i] - s[i - k]) / (k * step) * 100);
  return {climb: climb * FT, steep, line: s};
}
let last = 0;
async function street(a, b, flat) {
  const wait = last + 1050 - Date.now(); last = Math.max(Date.now(), last + 1050);
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  const q = {locations: [a, b].map(([lon, lat]) => ({lat, lon})), costing: 'bicycle', costing_options: {bicycle: {bicycle_type: 'Hybrid', use_hills: flat ? .1 : .6, use_roads: .3}}, elevation_interval: 30, units: 'kilometers', directions_type: 'none'};
  const r = await fetch(ROUTER + '?' + new URLSearchParams({json: JSON.stringify(q)}), {signal: AbortSignal.timeout(9000)});
  if (!r.ok) throw new Error(r.status);
  const leg = (await r.json()).trip.legs[0];
  return {path: decode(leg.shape), dist: leg.summary.length * 1000, ...hills(leg.elevation, leg.elevation_interval || 30)};
}

// Picks where to get on and off, then routes each choice. onUpdate is called as each route arrives.
export async function compare(from, to, {S, live, scoots, day, min}, onUpdate) {
  const V = s => live.get(s.uuid), near = p => S.filter(s => V(s)?.on).map(s => [metres(p, s.pos), s]).sort((a, b) => a[0] - b[0]).filter(x => x[0] < 1600);
  const starts = near(from), ends = near(to), opts = [];
  const straight = metres(from, to);
  for (const kind of ['ebike', 'classic']) {
    const n = s => kind === 'ebike' ? V(s).e : V(s).b - V(s).e;
    // one bike or dock could be gone on arrival, so a slightly farther station with more can win
    const a = starts.filter(x => n(x[1]) > 0).sort((x, y) => x[0] + (n(x[1]) < 2 ? 150 : 0) - y[0] - (n(y[1]) < 2 ? 150 : 0))[0];
    const b = ends.filter(x => V(x[1]).d > 0 && x[1] !== a?.[1]).sort((x, y) => x[0] + (V(x[1]).d < 2 ? 150 : 0) - y[0] - (V(y[1]).d < 2 ? 150 : 0))[0];
    if (a && b) opts.push({kind, on: a[1].pos, off: b[1].pos, start: a[1], end: b[1], left: n(a[1]), walk: [walkMin(a[0]), walkMin(b[0])]});
    else opts.push({kind, none: a ? 'No open dock near your destination' : `No ${kind === 'ebike' ? 'e-bike' : 'classic bike'} within a mile of your start`});
  }
  const need = straight * 1.5 / 1609 + 1, sc = scoots?.filter(s => miles(s) >= need).map(s => [metres(from, s.pos), s]).sort((a, b) => a[0] - b[0])[0];
  opts.push(sc && sc[0] < 1600 ? {kind: 'scooter', on: sc[1].pos, off: to, scoot: sc[1], walk: [walkMin(sc[0]), 0]} : {kind: 'scooter', none: scoots ? 'No scooter with enough battery within a mile' : 'Scooter positions aren’t available right now'});
  await prices();
  const settle = (o, r) => {
    Object.assign(o, r);
    o.ride = Math.max(2, Math.round(1 + o.dist / SPEED[o.kind] + (o.kind === 'classic' && o.climb ? o.climb / FT / 20 : 0)));
    o.total = o.walk[0] + o.ride + o.walk[1];
    o.cost = price[o.kind][0] + price[o.kind][1] * o.ride;
    if (o.end) o.dock = forecast(o.end, V(o.end), day, min, o.walk[0] + o.ride).dock;
  };
  const go = opts.filter(o => !o.none);
  for (const o of go) settle(o, {path: null, dist: metres(o.on, o.off) * 1.3, guess: true});
  onUpdate(opts);
  await Promise.all(go.map(o => street(o.on, o.off, o.kind === 'classic').then(r => settle(o, {...r, guess: false}), () => { o.failed = true; }).then(() => onUpdate(opts))));
  return opts;
}
export function advice(opts) {
  const ok = opts.filter(o => !o.none); if (!ok.length) return '';
  const fast = ok.reduce((a, b) => b.total < a.total ? b : a), cheap = ok.reduce((a, b) => b.cost < a.cost ? b : a), name = {ebike: 'the e-bike', classic: 'the classic bike', scooter: 'the scooter'};
  const Name = k => name[k][0].toUpperCase() + name[k].slice(1), c = ok.find(o => o.kind === 'classic'), hard = c && c.climb != null && (c.climb > 200 || c.steep >= 10);
  let t = fast === cheap ? `${Name(fast.kind)} is both fastest and cheapest.` : `${Name(fast.kind)} is fastest. ${Name(cheap.kind)} saves $${(fast.cost - cheap.cost).toFixed(2)} and takes ${cheap.total - fast.total} min longer.`;
  if (cheap.total === fast.total && fast !== cheap) t = `${Name(cheap.kind)} is cheapest and just as quick.`;
  if (hard) t += ` It’s a real climb on a classic bike: ${Math.round(c.climb)} feet up, with a stretch around ${Math.round(c.steep)}%.`;
  return t;
}
export {price};
