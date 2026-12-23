// Recorded dock counts (scripts/record.mjs): what a station really had at a given time on past days.
const get = async u => { const r = await fetch(u, {cache: 'no-store'}); if (!r.ok) throw new Error(r.status); return r.json(); };
let days = [[], [], []], byDate = {};
export async function loadDocks() {
  const next = [[], [], []], on = {};
  await Promise.all((await get('data/docks/index.json')).slice(-28).map(async f => {
    const w = new Date(f.slice(0, 10) + 'T12:00').getDay();
    const rows = await get('data/docks/' + f); next[w === 6 ? 1 : w === 0 ? 2 : 0].push(rows); on[f.slice(0, 10)] = rows;
  }));
  days = next; byDate = on;
}
const near = (rows, min) => { let b = null; for (const r of rows) if (Math.abs(r[0] - min) <= 12 && (!b || Math.abs(r[0] - min) < Math.abs(b[0] - min))) b = r; return b; };
// The real counts at one time on one date: station id → [bikes, open docks], or null
export const docksOn = (date, min) => byDate[date] ? near(byDate[date], min)?.[1] ?? null : null;
export const dockDates = () => Object.keys(byDate);
export const dockSpan = date => [byDate[date][0][0], byDate[date].at(-1)[0]];
export function docksAt(day, min) {
  const rows = days[day].map(d => near(d, min)).filter(Boolean);
  return rows.length ? {days: rows.length, bikes: id => rows.map(r => r[1][id]?.[0]).filter(x => x != null), loose: rows.map(r => r[2])} : null;
}
