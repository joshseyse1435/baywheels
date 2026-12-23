// Runs Fogline locally: serves app/, answers /api/scooters like Vercel does, and records scooter counts every 5 minutes.
//   node scripts/dev.mjs            http://localhost:8770
//   node scripts/dev.mjs --no-record
import {createServer} from 'node:http';
import {readFile, writeFile, mkdir, readdir, rename} from 'node:fs/promises';
import {extname, join, normalize, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {GET, read} from '../api/scooters.mjs';
import {count} from '../app/js/grid.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), APP = join(ROOT, 'app'), REC = join(ROOT, 'data', 'scooters');
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml'};
const HEADERS = Object.fromEntries(JSON.parse(await readFile(join(ROOT, 'vercel.json'))).headers[0].headers.map(h => [h.key, h.value]));

async function record() {
  try {
    const d = await read(), p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
      .formatToParts(d.at * 1000).map(x => [x.type, x.value]));
    const day = `${p.year}-${p.month}-${p.day}`, min = p.hour * 60 + +p.minute, f = join(REC, day + '.json');
    await mkdir(REC, {recursive: true});
    const rows = await readFile(f, 'utf8').then(JSON.parse).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
    if (rows.length && rows.at(-1)[0] >= min) return;
    rows.push([min, count(d.scooters)]);
    await writeFile(f + '.tmp', JSON.stringify(rows)); await rename(f + '.tmp', f);
  } catch (e) { console.error('Recording skipped:', e.message); }
}
if (!process.argv.includes('--no-record')) { record(); setInterval(record, 300_000); }

createServer(async (q, s) => {
  const send = (code, body, type) => s.writeHead(code, {...HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store'}).end(body);
  try {
    const path = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (path === '/api/scooters') { const r = await GET(); return send(r.status, await r.text(), 'application/json'); }
    if (path === '/data/scooters/index.json') return send(200, JSON.stringify((await readdir(REC).catch(() => [])).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort()), 'application/json');
    const base = path.startsWith('/data/scooters/') ? join(ROOT, 'data') : APP, rel = path.startsWith('/data/scooters/') ? path.slice(5) : path === '/' ? 'index.html' : path;
    const file = normalize(join(base, rel));
    if (!file.startsWith(base + sep)) return send(403, 'No', 'text/plain');
    send(200, await readFile(file), TYPES[extname(file)] || 'application/octet-stream');
  } catch { send(404, 'Not found', 'text/plain'); }
}).listen(8770, '127.0.0.1', () => console.log('Fogline on http://localhost:8770'));
