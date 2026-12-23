// Fills gaps in one set of scooter recordings with another, after checking every row.
//   node scripts/merge_recordings.mjs <from>/scooters <into>/scooters
// A row is added only where <into> has nothing within 3 minutes of it. Existing rows are never changed.
import {readdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {rowsOf, store} from './record.mjs';

export function check(rows) {
  if (!Array.isArray(rows)) return 'is not a list';
  let last = -1;
  for (const r of rows) {
    if (!Array.isArray(r) || r.length !== 2 || !Number.isInteger(r[0]) || r[0] <= last || r[0] > 1439) return `has a bad or out of order minute after ${last}`;
    last = r[0];
    if (!r[1] || typeof r[1] !== 'object' || Array.isArray(r[1])) return `has no counts at minute ${last}`;
    let n = 0;
    for (const [k, v] of Object.entries(r[1])) { if (!/^\d{1,2}\.-?\d{1,2}$/.test(k) || !Number.isInteger(v) || v < 1 || v > 2000) return `has a bad count at minute ${last}`; n += v; }
    if (n < 100 || n > 20000) return `has ${n} scooters at minute ${last}, which can't be right`;
  }
  return null;
}
export async function merge(from, into) {
  let added = 0, ok = true;
  for (const f of (await readdir(from)).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort()) {
    const more = JSON.parse(await readFile(join(from, f), 'utf8')), bad = check(more), day = f.slice(0, 10);
    if (bad) { console.error(`${f} ${bad}. Skipped.`); ok = false; continue; }
    const have = await rowsOf(into, day), extra = more.filter(r => have.every(h => Math.abs(h[0] - r[0]) >= 3));
    if (extra.length) await store(into, day, [...have, ...extra].sort((a, b) => a[0] - b[0]));
    added += extra.length; console.log(`${day}: ${extra.length} added, ${more.length - extra.length} already covered`);
  }
  return {added, ok};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [from, into] = process.argv.slice(2);
  if (!from || !into) { console.error('Usage: node scripts/merge_recordings.mjs <from>/scooters <into>/scooters'); process.exit(1); }
  process.exitCode = (await merge(from, into)).ok ? 0 : 1;
}
