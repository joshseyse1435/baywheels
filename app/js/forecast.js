// Will there be a bike? Starts from the live count and adds a typical day's arrivals and departures.
import {at} from './util.js';

// v: {b: bikes, d: open docks} now. Follows the chance of every possible bike count in 2-minute steps: bikes arrive and
// leave at the station's usual rate, nobody can take a bike from an empty station or return one to a full one.
export function forecast(s, v, day, from, mins) {
  const room = v.b + v.d;
  let p = new Float64Array(room + 1); p[v.b] = 1;
  for (let m = 0; m < mins; m += 2) {
    const w = Math.min(2, mins - m) / 60, out = at(s.f[day][0], from + m) * w, inn = at(s.f[day][1], from + m) * w, k = Math.ceil((out + inn) * 2) || 1, q0 = out / k, q1 = inn / k;
    for (let r = 0; r < k; r++) {
      const n = new Float64Array(room + 1);
      for (let b = 0; b <= room; b++) {
        const down = b ? q0 : 0, up = b < room ? q1 : 0;
        n[b] += p[b] * (1 - down - up); if (b) n[b - 1] += p[b] * down; if (b < room) n[b + 1] += p[b] * up;
      }
      p = n;
    }
  }
  return {expect: p.reduce((t, x, b) => t + x * b, 0), bike: 1 - p[0], dock: 1 - p[room]};
}
export const chance = p => p >= .95 ? 'Almost certainly' : p >= .8 ? 'Very likely' : p >= .6 ? 'Probably' : p >= .4 ? 'It’s a coin flip' : p >= .15 ? 'Probably not' : 'Very unlikely';
