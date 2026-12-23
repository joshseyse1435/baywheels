// Past days of bike rides, one small file each (scripts/build_days.py).
export const NONE = 511;                       // started or ended away from a San Francisco dock
const cache = new Map();
export const got = date => { const x = cache.get(date); return x?.rides ? x : null; };
export function loadRides(date, S) {
  if (!cache.has(date)) cache.set(date, fetch(`data/days/${date}.bin`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(buf => {
    const b = new Uint8Array(buf), rides = [], flow = S.map(() => [new Float32Array(24), new Float32Array(24)]), starts = new Float32Array(96);
    for (let i = 0; i < b.length; i += 5) {
      const lo = b[i] | b[i + 1] << 8 | b[i + 2] << 16, hi = b[i + 3] | b[i + 4] << 8;           // 24 + 16 bits
      const x = {t: lo & 2047, d: lo >> 11 & 127, a: lo >> 18 | (hi & 7) << 6, b: hi >> 3 & 511, e: hi >> 12 & 1};
      rides.push(x); starts[x.t / 15 | 0]++;
      if (x.a !== NONE) flow[x.a][0][x.t / 60 | 0]++;
      if (x.b !== NONE && x.t + x.d < 1440) flow[x.b][1][(x.t + x.d) / 60 | 0]++;
    }
    const day = {rides, flow, starts}; cache.set(date, day); return day;
  }).catch(e => { cache.delete(date); throw e; }));
  return Promise.resolve(cache.get(date));
}
