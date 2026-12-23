// Recorded days (scripts/record.mjs): an index of what exists, and each day's file fetched only when it's needed.
//   index.json          {date: [first minute, last minute, snapshots]}
//   <date>.json         [[minute, ...counts], ...]
const get = async u => { const r = await fetch(u, {cache: 'no-store'}); if (!r.ok) throw new Error(r.status); return r.json(); };
const kind = d => { const w = new Date(d + 'T12:00').getDay(); return w === 6 ? 1 : w === 0 ? 2 : 0; };
export function recordings(base, prep = () => ({})) {
  let index = {}; const cache = new Map();
  // d is a kind of day (0 weekday, 1 Saturday, 2 Sunday: the latest six of them) or one date
  const names = d => typeof d === 'number' ? Object.keys(index).filter(x => kind(x) === d).sort().slice(-6) : index[d] ? [d] : [];
  return {
    async load() { index = await get(base + 'index.json'); },
    dates: () => Object.keys(index).sort(),
    recorded: d => names(d).length,
    span: d => { const n = names(d).map(x => index[x]); return n.length ? [Math.min(...n.map(x => x[0])), Math.max(...n.map(x => x[1]))] : null; },
    of: d => names(d).map(x => cache.get(x)).filter(Boolean),
    // Fetches whatever is missing or has grown. True if anything new arrived.
    async ensure(d) {
      const got = await Promise.all(names(d).map(async x => {
        const n = index[x][2]; if (cache.get(x)?.n === n) return false;
        const rows = await get(base + x + '.json'); cache.set(x, {date: x, n, rows, ...prep(rows)}); return true;
      }));
      return got.some(Boolean);
    }
  };
}
// The snapshot closest to a minute, if it's close enough
export function near(rows, min, slack) {
  let lo = 0, hi = rows.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m][0] < min) lo = m + 1; else hi = m; }
  const best = [rows[lo - 1], rows[lo]].filter(Boolean).sort((a, b) => Math.abs(a[0] - min) - Math.abs(b[0] - min))[0];
  return best && Math.abs(best[0] - min) <= slack ? best : null;
}
