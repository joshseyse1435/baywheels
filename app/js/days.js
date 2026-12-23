// Past days of bike rides, one small file each (scripts/build_days.py), and how full each station probably was.
import {at} from './util.js';
export const NONE = 511;                       // started or ended away from a San Francisco dock
const cache = new Map();
export const got = date => { const x = cache.get(date); return x?.rides ? x : null; };
export function loadRides(date, S) {
  if (!cache.has(date)) cache.set(date, fetch(`data/days/${date}.bin`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(buf => {
    const b = new Uint8Array(buf), rides = [], flow = S.map(() => [new Float32Array(24), new Float32Array(24)]), moves = S.map(() => []), starts = new Float32Array(96);
    for (let i = 0; i < b.length; i += 5) {
      const lo = b[i] | b[i + 1] << 8 | b[i + 2] << 16, hi = b[i + 3] | b[i + 4] << 8;           // 24 + 16 bits
      const x = {t: lo & 2047, d: lo >> 11 & 127, a: lo >> 18 | (hi & 7) << 6, b: hi >> 3 & 511, e: hi >> 12 & 1};
      rides.push(x); starts[x.t / 15 | 0]++;
      if (x.a !== NONE) { flow[x.a][0][x.t / 60 | 0]++; moves[x.a].push([x.t, -1]); }
      if (x.b !== NONE && x.t + x.d < 1440) { flow[x.b][1][(x.t + x.d) / 60 | 0]++; moves[x.b].push([x.t + x.d, 1]); }
    }
    const day = {rides, flow, starts, levels: S.map((s, i) => level(s.cap, bins => { for (const [t, v] of moves[i]) bins[t / 10 | 0] += v; }))};
    cache.set(date, day); return day;
  }).catch(e => { cache.delete(date); throw e; }));
  return Promise.resolve(cache.get(date));
}
// Bikes at a station every 10 minutes. The start is unknown, so take the one closest to 45% full that the day's rides allow.
// Where no start works, vans must have moved bikes, and the level stops at empty or full.
function level(cap, add) {
  const step = new Float32Array(144), out = new Float32Array(145); add(step);
  let c = 0, lo = 0, hi = 0; for (const v of step) { c += v; lo = Math.min(lo, c); hi = Math.max(hi, c); }
  let n = cap * .45; if (-lo <= cap - hi) n = Math.max(-lo, Math.min(cap - hi, n));
  out[0] = n; step.forEach((v, i) => { n = Math.max(0, Math.min(cap, n + v)); out[i + 1] = n; });
  return out;
}
const usual = [];
export const usualLevels = (S, kind) => usual[kind] ??= S.map(s => level(s.cap, b => { for (let i = 0; i < 144; i++) b[i] = (at(s.f[kind][1], i * 10 + 5) - at(s.f[kind][0], i * 10 + 5)) / 6; }));
export const read = (levels, min) => { const x = Math.min(143.99, min / 10), i = x | 0; return levels[i] + (levels[i + 1] - levels[i]) * (x - i); };
