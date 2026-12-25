// Runs Last Bike Standing locally: serves app/, answers /api/scooters like Vercel does, and records bike dock counts every 5 minutes.
// Scooters are recorded by GitHub (.github/workflows/record.yml), so the app reads those from there.
//   node scripts/dev.mjs            http://localhost:8770
//   node scripts/dev.mjs --no-record
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {GET} from '../api/scooters.mjs';
import {record} from './record.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), APP = join(ROOT, 'app'), DATA = join(ROOT, 'data');
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json'};
const HEADERS = Object.fromEntries(JSON.parse(await readFile(join(ROOT, 'vercel.json'))).headers[0].headers.map(h => [h.key, h.value]));

if (!process.argv.includes('--no-record')) { const log = () => record(DATA, ['docks', 'prices']); log(); setInterval(log, 300_000); }

createServer(async (q, s) => {
  const send = (code, body, type) => s.writeHead(code, {...HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store'}).end(body);
  try {
    const path = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (path === '/api/scooters') { const r = await GET(); return send(r.status, await r.text(), 'application/json'); }
    const rec = path.startsWith('/data/docks/'), base = rec ? DATA : APP, rel = rec ? path.slice(5) : path === '/' ? 'index.html' : path;
    const file = normalize(join(base, rel));
    if (!file.startsWith(base + sep)) return send(403, 'No', 'text/plain');
    send(200, await readFile(file), TYPES[extname(file)] || 'application/octet-stream');
  } catch { send(404, 'Not found', 'text/plain'); }
}).listen(8770, '127.0.0.1', () => console.log('Last Bike Standing on http://localhost:8770'));
