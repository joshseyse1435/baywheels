// Saves one snapshot of scooters and docks: how many scooters / loose bikes per ~250 m cell, and bikes and docks per station.
//   node scripts/record.mjs <folder>     writes <folder>/scooters/<date>.json, <folder>/docks/<date>.json and an index.json in each
import {readFile, writeFile, mkdir, readdir, rename} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {read} from '../api/scooters.mjs';
import {count} from '../app/js/grid.js';

const GBFS = 'https://gbfs.lyft.com/gbfs/2.3/bay/en/', DAY = /^\d{4}-\d\d-\d\d\.json$/;
const get = async f => { const r = await fetch(GBFS + f + '.json', {signal: AbortSignal.timeout(10000)}); if (!r.ok) throw new Error('Lyft feed answered ' + r.status); return (await r.json()).data; };

async function add(dir, day, row) {
  await mkdir(dir, {recursive: true});
  const f = join(dir, day + '.json');
  const rows = await readFile(f, 'utf8').then(JSON.parse).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
  if (!rows.length || rows.at(-1)[0] < row[0]) {
    rows.push(row);
    await writeFile(f + '.tmp', JSON.stringify(rows)); await rename(f + '.tmp', f);
  }
  await writeFile(join(dir, 'index.json'), JSON.stringify((await readdir(dir)).filter(x => DAY.test(x)).sort()));
}
async function docks() {
  const [info, status, free] = await Promise.all(['station_information', 'station_status', 'free_bike_status'].map(get));
  const id = new Map(info.stations.filter(s => s.short_name?.startsWith('SF-')).map(s => [s.station_id, s.short_name])), o = {};
  for (const s of status.stations) if (id.has(s.station_id) && s.is_installed && s.is_renting) o[id.get(s.station_id)] = [s.num_bikes_available, s.num_docks_available];
  return [o, count(free.bikes.filter(b => !b.is_disabled && !b.is_reserved && b.lat > 37.70 && b.lat < 37.84 && b.lon > -122.52 && b.lon < -122.35).map(b => [b.lon, b.lat]))];
}
// Lyft's listed prices, saved only when they change, to catch any game day pricing.
async function prices(dir, when) {
  const now = Object.fromEntries((await get('system_pricing_plans')).plans.map(p => [p.plan_id, [+p.price, p.per_min_pricing?.[0]?.rate ?? null]])), f = join(dir, 'prices.json');
  const log = await readFile(f, 'utf8').then(JSON.parse).catch(e => { if (e.code === 'ENOENT') return {changes: []}; throw e; });
  if (JSON.stringify(log.changes.at(-1)?.[1]) !== JSON.stringify(now)) log.changes.push([when, now]);
  log.checked = when; log.checks = (log.checks || 0) + 1;
  await writeFile(f + '.tmp', JSON.stringify(log)); await rename(f + '.tmp', f);
}
export async function record(dir) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
    .formatToParts(new Date()).map(x => [x.type, x.value])), day = `${p.year}-${p.month}-${p.day}`, min = p.hour * 60 + +p.minute;
  const done = await Promise.allSettled([read().then(d => add(join(dir, 'scooters'), day, [min, count(d.scooters)])), docks().then(d => add(join(dir, 'docks'), day, [min, ...d])), prices(dir, day + ' ' + p.hour + ':' + p.minute)]);
  for (const x of done) if (x.status === 'rejected') console.error('Recording skipped:', x.reason.message);
  return done.every(x => x.status === 'fulfilled');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await record(process.argv[2] || 'data') ? 0 : 1;
