import {$, esc, num, plural, clock, metres, walkMin, at, sfNow, DAYS, NEEDS, OPC} from './util.js';
import {dayCurve} from './charts.js';
import {hoodFinder, liveScooters, loadHistory, same, miles, level, recorded, span, total, frame} from './scooters.js';
import {loadDocks, docksAt} from './docks.js';
import {forecast, chance} from './forecast.js';
import {gapCells, gaps} from './gaps.js';
import {centre} from './grid.js';
import {compare, advice, price} from './trip.js';
import {eventsPage, cityPage, aboutPage} from './city.js';

const GBFS = 'https://gbfs.lyft.com/gbfs/2.3/bay/en/';
const COL = {empty: '#ff5a36', low: '#ffc24b', ok: '#54e0b5', full: '#8fb4ff', out: '#ff8a4c', in: '#8fb4ff', even: '#c9d6d2', off: '#5b7475'};
const SF = [[-122.517, 37.706], [-122.355, 37.835]];
const wide = () => innerWidth > 860, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const json = (u, o) => fetch(u, o).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

const [S, city, hoods, events, style] = await Promise.all([json('data/stations.json'), json('data/city.json'), json('data/hoods.json'), json('data/events.json'),
  json('https://tiles.openfreemap.org/styles/dark')]).catch(e => { $('now').textContent = 'The map could not load. Check your connection and refresh.'; throw e; });
const byId = new Map(S.map((s, i) => [s.id, i]));
S.forEach((s, i) => { s.i = i; s.name = s.name.replace(/ - Two Segments$/, ''); s.pos = [s.lon, s.lat]; });
const H = city.hoods;
hoods.features.forEach((f, i) => { H[i].i = i; H[i].c = f.properties.c; });

const hoodOf = hoodFinder(hoods.features);
let scoots = null, scootAt = 0, scootFail = false, historyAt = 0;
const st = {mode: 'bike', minMiles: 0, scoot: null, live: true, ...sfNow(), need: null, reports: false, what: 'complaints', op: 'Lime', sel: null, hood: null, trip: null, event: null, pin: null, playing: false};
const scootMode = () => st.mode === 'scoot';
const bikeMode = () => st.mode === 'bike', gapMode = () => st.mode === 'gaps', recMode = () => scootMode() || gapMode();   // recMode: past times come from our recordings
const HASH = {bike: '', scoot: '#scooters', trip: '#trip', gaps: '#gaps'};
const home = () => { const t = HASH[st.mode]; if (location.hash === t) { st.scoot = null; route(); } else location.hash = t; };
let live = null, liveAt = 0, liveFail = false, loose = [], ready = false;

// ---------- map ----------
const tint = {background: ['background-color', '#0d2427'], water: ['fill-color', '#06151a'], landuse_park: ['fill-color', '#12332f'],
  landcover_wood: ['fill-color', '#12332f'], landuse_residential: ['fill-color', '#0d2427'], building: ['fill-color', '#15343a']};
style.layers = style.layers.filter(l => l.source !== 'ne2_shaded' && !/^(boundary|road_oneway|place_(state|country|city|town|village))/.test(l.id));
for (const l of style.layers) {
  l.paint ??= {};
  if (tint[l.id]) l.paint = {[tint[l.id][0]]: tint[l.id][1]};
  else if (l.type === 'line' && l['source-layer'] === 'transportation') l.paint['line-color'] = /major|motorway/.test(l.id) ? '#24494e' : '#183a3e';
  else if (l.type === 'symbol') { l.paint['text-color'] = '#8ca5a4'; l.paint['text-halo-color'] = '#0a1c1f'; }
}
const map = new maplibregl.Map({container: 'map', style, bounds: SF, fitBoundsOptions: {padding: wide() ? 30 : 10}, minZoom: 10, maxZoom: 18, pitch: 0,
  maxBounds: [[-122.75, 37.6], [-122.1, 37.95]], attributionControl: false});
map.addControl(new maplibregl.AttributionControl({compact: false}));
map.addControl(new maplibregl.NavigationControl({showCompass: false}), 'bottom-right');
const whole = () => map.fitBounds(SF, {padding: wide() ? 24 : 8, pitch: 0, bearing: 0, duration: calm ? 0 : 900});
map.addControl({onAdd() {
  const d = document.createElement('div'); d.className = 'maplibregl-ctrl maplibregl-ctrl-group home';
  d.innerHTML = '<button type="button" aria-label="Show the whole city" title="Show the whole city"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button><button type="button" class="near" aria-label="Near me"><svg viewBox="0 0 24 24"><path d="M12 2v4M12 18v4M2 12h4M18 12h4M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0z"/></svg></button>';
  d.firstChild.onclick = whole; d.lastChild.onclick = () => $('nearme').click(); return this.el = d;
}, onRemove() { this.el.remove(); }}, 'bottom-right');
const fc = features => ({type: 'FeatureCollection', features});
const pt = (c, properties, id) => ({type: 'Feature', id, properties, geometry: {type: 'Point', coordinates: c}});

map.once('style.load', () => {   // not 'load': our dots must appear even if the background map's server is down
  const label = style.layers.find(l => l.type === 'symbol')?.id;
  map.addSource('hoods', {type: 'geojson', data: hoods});
  map.addLayer({id: 'hood-fill', type: 'fill', source: 'hoods', paint: {'fill-color': '#1d4a4b', 'fill-opacity': ['case', ['boolean', ['feature-state', 'on'], false], .5, .16]}}, label);
  map.addLayer({id: 'hood-line', type: 'line', source: 'hoods', paint: {'line-color': '#3b6a6c', 'line-width': ['case', ['boolean', ['feature-state', 'on'], false], 2, .6]}}, label);
  map.addLayer({id: 'b3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14.2, paint: {
    'fill-extrusion-color': '#1b4046', 'fill-extrusion-opacity': .75, 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0]}}, label);
  for (const id of ['gaps', 'walks', 'lines', 'loose', 'stations']) map.addSource(id, {type: 'geojson', data: fc([])});
  map.addLayer({id: 'gaps', type: 'fill', source: 'gaps', paint: {'fill-color': ['get', 'c'], 'fill-opacity': ['get', 'o'], 'fill-antialias': false}}, label);
  map.addLayer({id: 'walks', type: 'line', source: 'walks', layout: {'line-cap': 'round'}, paint: {'line-color': '#edf3f0', 'line-width': 3, 'line-dasharray': [.1, 2]}});
  map.addLayer({id: 'lines', type: 'line', source: 'lines', layout: {'line-cap': 'round'}, paint: {'line-color': ['get', 'c'], 'line-width': ['get', 'w'], 'line-opacity': .85}});
  map.addLayer({id: 'loose', type: 'circle', source: 'loose', paint: {'circle-color': '#edf3f0', 'circle-opacity': .6, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, .9, 16, 4]}});
  const r = k => ['interpolate', ['exponential', 1.5], ['zoom'], 11, ['*', ['get', 'r'], k], 16, ['*', ['get', 'r'], 3.4 * k]];
  map.addLayer({id: 'glow', type: 'circle', source: 'stations', paint: {'circle-color': ['get', 'c'], 'circle-radius': r(3), 'circle-blur': 1, 'circle-opacity': ['*', ['get', 'o'], .34]}});
  map.addLayer({id: 'dots', type: 'circle', source: 'stations', paint: {'circle-color': ['case', ['get', 'ring'], '#0a1c1f', ['get', 'c']], 'circle-radius': r(1),
    'circle-opacity': ['get', 'o'], 'circle-stroke-color': ['case', ['get', 'sel'], '#ffffff', ['get', 'c']], 'circle-stroke-opacity': ['get', 'o'], 'circle-stroke-width': ['case', ['get', 'sel'], 3, ['get', 'ring'], 1.6, 0]}});
  map.addLayer({id: 'names', type: 'symbol', source: 'stations', minzoom: 14.3, layout: {'text-field': ['get', 'name'], 'text-size': 12.5, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'], 'text-optional': true},
    paint: {'text-color': '#edf3f0', 'text-halo-color': '#0a1c1f', 'text-halo-width': 1.4, 'text-opacity': ['get', 'o']}});
  for (const l of ['dots', 'hood-fill']) {
    map.on('mouseenter', l, () => map.getCanvas().style.cursor = 'pointer');
    map.on('mouseleave', l, () => map.getCanvas().style.cursor = '');
  }
  map.on('click', e => {
    const p = e.point, box = [[p.x - 9, p.y - 9], [p.x + 9, p.y + 9]];
    if (scootMode() && st.live && !st.reports) {
      const hit = map.queryRenderedFeatures(box, {layers: ['scoots']}).map(f => shown[f.id]).sort((a, b) => metres(a.pos, e.lngLat.toArray()) - metres(b.pos, e.lngLat.toArray()))[0];
      if (hit) return pickScooter(hit);
    }
    const near = st.reports || !bikeMode() ? [] : map.queryRenderedFeatures(box, {layers: ['dots']});
    if (near.length) {
      const best = near.map(f => S[f.id]).sort((a, b) => metres(a.pos, e.lngLat.toArray()) - metres(b.pos, e.lngLat.toArray()))[0];
      location.hash = 's=' + best.id;
    } else if (st.mode !== 'trip') {
      const h = map.queryRenderedFeatures(p, {layers: ['hood-fill']})[0];
      if (h) { st.scoot = null; location.hash = 'n=' + h.id; } else home();
    }
  });
  map.addSource('scoots', {type: 'geojson', data: fc([])});
  map.addLayer({id: 'scoots', type: 'circle', source: 'scoots', layout: {'circle-sort-key': ['case', ['get', 'sel'], 1, 0]}, paint: {'circle-color': ['get', 'c'], 'circle-opacity': .92,
    'circle-radius': ['interpolate', ['exponential', 1.4], ['zoom'], 11, ['case', ['get', 'sel'], 6, 1.7], 14, ['case', ['get', 'sel'], 9, 4.2], 17, ['case', ['get', 'sel'], 12, 8]],
    'circle-stroke-color': ['case', ['get', 'sel'], '#ffffff', '#0a1c1f'], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['get', 'sel'], 3, 0], 14, ['case', ['get', 'sel'], 3, 1]]}});
  map.on('mouseenter', 'scoots', () => map.getCanvas().style.cursor = 'pointer');
  map.on('mouseleave', 'scoots', () => map.getCanvas().style.cursor = '');
  ready = true;
  route(); paint();
});

// ---------- what each station looks like at the chosen time ----------
const flowAt = (s, k) => at((st.event?.f?.[s.i] || s.f[st.day])[k], st.min);
function state(s) {
  if (st.live) {
    const v = live?.get(s.uuid);
    if (!v || !v.on) return {k: 'off', r: 1.6};
    return {k: !v.b ? 'empty' : !v.d ? 'full' : v.b <= 3 ? 'low' : 'ok', r: 2 + Math.sqrt(v.b) * .62};
  }
  const o = flowAt(s, 0), i = flowAt(s, 1), sum = o + i, bal = sum ? (i - o) / sum : 0;
  return {k: sum < .3 ? 'off' : bal > .15 ? 'in' : bal < -.15 ? 'out' : 'even', r: 1.4 + Math.sqrt(sum) * .95};
}
// Does a station have what the chosen filter asks for?
const meets = s => { if (!st.need || !st.live) return true; const v = live?.get(s.uuid), n = NEEDS[st.need]; return !!v?.on && n[3](v) >= n[4]; };
let lastPaint = 0, shown = [];
function paint() {
  if (!ready) return;
  lastPaint = performance.now();
  map.getSource('gaps').setData(fc(gapMode() ? gapNow().map((k, i) => ({type: 'Feature', properties: {c: GAP[k][0], o: GAP[k][1]}, geometry: {type: 'Polygon', coordinates: cellsOf()[i].ring}})) : []));
  if (st.mode === 'trip') {
    const o = st.trip?.opts.find(x => x.kind === st.trip.pick && !x.none), stop = (s, i) => pt(s.pos, {c: RIDE[o.kind][1], r: 5, o: 1, ring: false, sel: true, name: s.name}, i), dot = (p, name, i) => pt(p, {c: '#edf3f0', r: 4, o: 1, ring: false, sel: false, name}, i);
    map.getSource('stations').setData(fc(o ? [o.start && stop(o.start, o.start.i), o.end && stop(o.end, o.end.i), o.scoot && stop({pos: o.on, name: 'Lime scooter'}, 9999), dot(st.trip.from, 'Start', 9998), dot(st.trip.to, 'Destination', 9997)].filter(Boolean) : []));
    map.getSource('scoots').setData(fc([]));
  } else if (gapMode()) {
    map.getSource('stations').setData(fc([])); map.getSource('scoots').setData(fc([]));
  } else if (scootMode()) {
    shown = st.live && !st.reports && scoots ? scoots.filter(s => miles(s) >= st.minMiles) : [];
    if (st.scoot && !shown.includes(st.scoot)) shown.push(st.scoot);
    map.getSource('scoots').setData(fc(shown.map((s, i) => pt(s.pos, {c: COL[level(s)], sel: s === st.scoot}, i))));
    const f = st.live || st.reports ? null : frame(st.day, st.min);
    map.getSource('stations').setData(fc(f ? f.list.map((c, i) => pt(c.pos, {c: COL[c.d == null || Math.abs(c.d) < .75 ? 'even' : c.d > 0 ? 'in' : 'out'], r: 1 + Math.sqrt(c.n) * 1.25, o: 1, ring: false, sel: false, name: ''}, i)) : []));
  } else map.getSource('scoots').setData(fc([])), map.getSource('stations').setData(fc(st.reports ? [] : S.map(s => {
    const v = state(s), on = meets(s), sel = st.sel === s.i;
    return pt(s.pos, {c: COL[v.k], r: v.r + (sel ? 1.5 : 0), o: on || sel ? 1 : .1, ring: v.k === 'empty', sel, name: s.name}, s.i);
  })));
  map.getSource('loose').setData(fc(st.live && !st.reports && (!st.need || st.need === 'ebikes') && bikeMode() ? loose.map(p => pt(p, {})) : []));
  if (st.reports) {
    const rows = city[st.what].hoods, max = Math.max(...rows.map(r => r[st.op]));
    map.setPaintProperty('hood-fill', 'fill-color', ['interpolate', ['linear'], ['at', ['id'], ['literal', rows.map(r => Math.sqrt(r[st.op] / (max || 1)))]], 0, '#12302f', 1, OPC[st.op]]);
    map.setPaintProperty('hood-fill', 'fill-opacity', .72);
  } else {
    map.setPaintProperty('hood-fill', 'fill-color', '#1d4a4b');
    map.setPaintProperty('hood-fill', 'fill-opacity', ['case', ['boolean', ['feature-state', 'on'], false], .5, .16]);
  }
}
function arc(a, b, bow = .16) {
  const k = Math.cos(37.77 * Math.PI / 180), dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
  const c = [(a[0] + b[0]) / 2 - dy * bow / k, (a[1] + b[1]) / 2 + dx * bow];
  return u => [(1 - u) ** 2 * a[0] + 2 * u * (1 - u) * c[0] + u * u * b[0], (1 - u) ** 2 * a[1] + 2 * u * (1 - u) * c[1] + u * u * b[1]];
}
const line = (a, b, c, w) => { const f = arc(a, b); return {type: 'Feature', properties: {c, w}, geometry: {type: 'LineString', coordinates: Array.from({length: 25}, (_, i) => f(i / 24))}}; };
const setLines = l => ready && map.getSource('lines').setData(fc(l));

// ---------- live feed ----------
let docksLoaded = 0;
async function pollScooters() {
  try {
    const d = await liveScooters(hoodOf);
    scoots = d.list; scootAt = d.at; scootFail = false;
    if (st.scoot) { const s = same(scoots, st.scoot); if (s) st.scoot = s; else st.scoot.gone = true; }
  } catch { scootFail = true; }
  if (recMode() && Date.now() - historyAt > 290000) {
    const r = await Promise.allSettled([loadHistory(hoodOf), loadDocks()]);
    historyAt = Date.now() - (r.some(x => x.status === 'rejected') ? 235000 : 0);   // nothing yet: look again in a minute
  }
  if (!recMode()) return;
  if (st.live) Object.assign(st, sfNow());
  if (st.live || !st.playing) refresh();
}
async function poll() {
  if (!bikeMode()) await pollScooters();
  else if (Date.now() - docksLoaded > 290000) { docksLoaded = Date.now(); loadDocks().catch(() => {}); }
  if (scootMode()) return;
  try {
    const [a, b] = await Promise.all([json(GBFS + 'station_status.json', {cache: 'no-store'}), json(GBFS + 'free_bike_status.json', {cache: 'no-store'})]);
    live = new Map(a.data.stations.map(x => [x.station_id, {b: x.num_bikes_available, e: x.num_ebikes_available || 0, d: x.num_docks_available, on: x.is_installed && x.is_renting}]));
    loose = b.data.bikes.filter(x => !x.is_disabled && !x.is_reserved && x.lon > SF[0][0] && x.lon < SF[1][0] && x.lat > SF[0][1] && x.lat < SF[1][1]).map(x => [x.lon, x.lat]);
    liveAt = a.last_updated; liveFail = false;
  } catch { liveFail = true; }
  if (st.live && !scootMode()) { Object.assign(st, sfNow()); refresh(); }
}

// ---------- left panel ----------
const go = (hash, title, sub, val, color) => `<li><button data-go="${hash}"><b>${esc(title)}</b><small>${esc(sub)}</small><em style="color:${color}">${val}</em></button></li>`;
function panel() {
  let h;
  if (st.reports) {
    const src = city[st.what], rows = src.hoods.map((r, i) => [H[i], r[st.op]]).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const total = src.hoods.reduce((n, r) => n + r[st.op], 0);
    h = `<p class="lead">${num(total)} ${st.op === 'Lyft' ? 'Lyft bike' : st.op + ' scooter'} ${st.what} in the 12 months to ${new Date(src.until + '-15T12:00').toLocaleDateString('en-US', {month: 'long', year: 'numeric'})}.</p>
      <h3>Most ${st.what}</h3><ul class="list">${rows.map(([x, v]) => go('n=' + x.i, x.name, `${num(v / total * 100)}% of the city’s total`, num(v), OPC[st.op])).join('')}</ul>`;
  } else if (st.mode === 'trip') h = '';
  else if (gapMode()) h = gapPanel();
  else if (scootMode()) h = scootPanel();
  else if (st.event) h = eventPanel();
  else if (st.live) {
    if (!live) h = `<p class="lead">${liveFail ? 'The live feed isn’t answering. Trying again every minute. Typical days still work below.' : 'Counting bikes…'}</p>`;
    else {
      const on = S.filter(s => live.get(s.uuid)?.on), b = on.reduce((n, s) => n + live.get(s.uuid).b, 0), empty = on.filter(s => !live.get(s.uuid).b);
      const pick = on.filter(meets), need = NEEDS[st.need], amount = need ? s => need[3](live.get(s.uuid)) : s => live.get(s.uuid).b;
      const V = s => live.get(s.uuid), from = st.pin;
      const good = pick.filter(s => amount(s) > (from || need ? 0 : 3)).sort((x, y) => from ? metres(st.pin, x.pos) - metres(st.pin, y.pos) : amount(y) - amount(x)).slice(0, 5);
      const dry = need ? [] : pick.filter(s => !V(s).b).sort((x, y) => y.perday - x.perday).slice(0, 5);
      h = `<p class="lead">${num(b)} bikes are docked in San Francisco right now, and ${num(loose.length)} more are parked on the street. ${plural(empty.length, 'station')} ${empty.length === 1 ? 'is' : 'are'} empty.</p>
        ${need ? `<p class="note">${plural(pick.length, 'station')} match “${need[0]}”.</p>` : ''}<h3>${from ? (need ? 'Closest matches to you' : 'Closest bikes to you') : need ? need[5] : 'Plenty of bikes'}</h3><ul class="list">${good.map(s => go('s=' + s.id, s.name, from ? `${walkMin(metres(st.pin, s.pos))} min walk` : H[s.hood].name, amount(s), COL[amount(s) > 3 ? 'ok' : 'low'])).join('')}</ul>
        ${dry.length ? `<h3>Popular but empty</h3><ul class="list">${dry.map(s => go('s=' + s.id, s.name, H[s.hood].name, 0, COL.empty)).join('')}</ul>` : ''}
        <p class="note">${liveFail ? 'Live feed interrupted. Showing' : 'Counts from'} ${new Date(liveAt * 1000).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles'})}.</p>`;
    }
  } else {
    const w = st.day ? [st.day === 1 ? 5 : 6] : [0, 1, 2, 3, 4], rate = at(city.hourdow[w[0]].map((_, i) => w.reduce((n, d) => n + city.hourdow[d][i], 0) / w.length), st.min);
    const net = S.map(s => [s, flowAt(s, 1) - flowAt(s, 0)]).sort((a, b) => b[1] - a[1]);
    const row = ([s, v]) => go('s=' + s.id, s.name, H[s.hood].name, (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1), COL[v > 0 ? 'in' : 'out']);
    h = `<p class="lead">Around ${clock(st.min)} on a typical ${DAYS[st.day]}, people start about ${num(rate)} bike rides an hour.</p>
      <h3>Filling up</h3><ul class="list">${net.filter(x => x[1] > .05).slice(0, 5).map(row).join('')}</ul>
      <h3>Emptying out</h3><ul class="list">${net.filter(x => x[1] < -.05).slice(-5).reverse().map(row).join('')}</ul>
      <p class="note">Bikes gained or lost per hour, on average, September to November 2026.</p>`;
  }
  $('now').innerHTML = h;
}
function eventPanel() {
  const e = st.event, h = Math.floor(st.min / 60), net = e.f ? S.map(s => [s, flowAt(s, 1) - flowAt(s, 0)]).sort((a, b) => b[1] - a[1]) : [];
  const row = ([s, v]) => go('s=' + s.id, s.name, H[s.hood].name, (v > 0 ? '+' : '−') + Math.abs(v).toFixed(0), COL[v > 0 ? 'in' : 'out']);
  const up = net.filter(x => x[1] >= 1).slice(0, 5), down = net.filter(x => x[1] <= -1).slice(-5).reverse();
  return `<h2>${esc(e.title)}</h2><p style="margin:6px 0 14px">${esc(e.text)}</p>
    <p class="lead">In the ${clock(h * 60)} hour, people started ${num(e.city[0][h])} rides. A normal ${e.dow} has about ${num(e.city[1][h])}.</p>
    ${up.length ? `<h3>Filling up</h3><ul class="list">${up.map(row).join('')}</ul>` : ''}${down.length ? `<h3>Emptying out</h3><ul class="list">${down.map(row).join('')}</ul>` : ''}
    <p class="note">Bikes gained or lost per hour that day, from rides between docks. <a href="#events">All events</a></p>`;
}
// ---------- gaps: places with nothing to ride nearby ----------
const GAP = {none: ['#ff5a36', .62], bike: ['#8fb4ff', .4], scoot: ['#a6e05c', .34], both: ['#54e0b5', .1]};
const PARKS = new Set(['Golden Gate Park', 'McLaren Park', 'Lincoln Park']);
const cellsOf = () => gapCells(hoodOf);
let gapMemo = {};
function gapNow() {
  const key = st.live ? 'live' + liveAt + '/' + scootAt : st.day + '/' + Math.round(st.min / 5);
  if (gapMemo.key === key) return gapMemo.v;
  let bikes, sc;
  if (st.live) {
    if (!live || !scoots) return cellsOf().map(() => 'both');
    bikes = [...S.filter(s => live.get(s.uuid)?.on && live.get(s.uuid).b).map(s => s.pos), ...loose]; sc = scoots.map(s => s.pos);
  } else {
    const d = docksAt(st.day, st.min), f = frame(st.day, st.min);
    if (!d || !f) return cellsOf().map(() => 'both');
    const mean = a => a.reduce((n, x) => n + x, 0) / a.length, spots = {};
    d.loose.forEach(c => { for (const k in c) spots[k] = (spots[k] || 0) + c[k] / d.days; });
    bikes = [...S.filter(s => { const b = d.bikes(s.id); return b.length && mean(b) >= .5; }).map(s => s.pos), ...Object.keys(spots).filter(k => spots[k] >= .5).map(centre)];
    sc = f.list.filter(c => c.n >= .5).map(c => c.pos);
  }
  return (gapMemo = {key, v: gaps(cellsOf(), bikes, sc)}).v;
}
const gapReady = () => st.live ? live && scoots : docksAt(st.day, st.min) && frame(st.day, st.min);
function gapPanel() {
  if (!gapReady()) return st.live ? `<p class="lead">${liveFail || scootFail ? 'One of the live feeds isn’t answering. Trying again every minute.' : 'Measuring gaps…'}</p>`
    : `<p class="lead">Nothing recorded for ${clock(st.min)} on a ${DAYS[st.day]} yet.</p><p class="note">Past bike and scooter positions aren’t published, so this fills in as Fogline records them.</p>`;
  const g = gapNow(), by = H.map(() => ({n: 0, none: 0})), all = {none: 0, bike: 0, scoot: 0, both: 0};
  g.forEach((k, i) => { all[k]++; const b = by[cellsOf()[i].hood]; b.n++; if (k === 'none') b.none++; });
  const p = k => num(all[k] / g.length * 100) + '%', worst = H.map(h => [h, by[h.i].none / (by[h.i].n || 1)]).filter(([h, v]) => v >= .05 && !PARKS.has(h.name) && by[h.i].n > 5).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return `<p class="lead">${p('none')} of San Francisco has no bike and no scooter within about a 5 minute walk${st.live ? ' right now' : ` around ${clock(st.min)} on a ${DAYS[st.day]}`}.</p>
    <p>Only scooters reach ${p('scoot')}, only bikes reach ${p('bike')}, and both reach ${p('both')}.</p>
    ${worst.length ? `<h3>Biggest gaps</h3><ul class="list">${worst.map(([h, v]) => go('n=' + h.i, h.name, 'of the neighborhood has neither', num(v * 100) + '%', COL.empty)).join('')}</ul>` : ''}
    <p class="note">Measured by land area, so parks and hillsides count. The list leaves out the biggest parks. Lyft and Lime data.</p>`;
}
function gapCard(h) {
  const g = gapNow(), mine = g.filter((_, i) => cellsOf()[i].hood === h.i), v = S.filter(s => s.hood === h.i).map(s => live?.get(s.uuid)).filter(x => x?.on);
  return `<h2>${esc(h.name)}</h2><p class="sub">Bikes and scooters together</p><div class="counts"><div><b>${num(v.reduce((n, x) => n + x.b, 0))}</b>docked bikes now</div><div><b>${num(scoots?.filter(s => s.hood === h.i).length || 0)}</b>scooters now</div><div><b>${num(mine.filter(k => k === 'none').length / (mine.length || 1) * 100)}%</b>has neither</div></div>
    <div class="acts"><button class="primary" data-from>Get there from here</button></div>`;
}
const since = t => new Date(t * 1000).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles'});
let listed = [];
function scootPanel() {
  if (st.live) {
    if (!scoots) return `<p class="lead">${scootFail ? 'The scooter feed isn’t answering. Trying again every minute.' : 'Finding scooters…'}</p>`;
    const ok = scoots.filter(s => miles(s) >= st.minMiles), note = `<p class="note">${scootFail ? 'Live feed interrupted. Showing' : 'Positions from'} ${since(scootAt)}. Scooters being ridden aren’t shown. Location data from Lime.</p>`;
    const lead = `<p class="lead">${num(ok.length)} Lime scooters are parked in San Francisco right now${st.minMiles ? ` with ${st.minMiles} miles or more left` : ''}.</p>`;
    if (st.pin) {
      listed = ok.map(s => [metres(st.pin, s.pos), s]).sort((a, b) => a[0] - b[0]).slice(0, 8);
      return lead + `<h3>Closest to you</h3><ul class="list">${listed.map(([m, s], i) => `<li><button data-scoot="${i}"><b>${walkMin(m)} min walk</b><small>${num(m * 3.281)} feet away</small><em style="color:${COL[level(s)]}">${miles(s).toFixed(miles(s) < 10 ? 1 : 0)} mi</em></button></li>`).join('')}</ul>` + note;
    }
    const n = H.map(h => [h, 0]); ok.forEach(s => { if (s.hood != null) n[s.hood][1]++; });
    return lead + `<h3>Where they are</h3><ul class="list">${n.sort((a, b) => b[1] - a[1]).slice(0, 10).map(([h, v]) => go('n=' + h.i, h.name, `${num(v / (ok.length || 1) * 100)}% of the city’s scooters`, num(v), OPC.Lime)).join('')}</ul>` + note;
  }
  const f = frame(st.day, st.min), sp = span(st.day);
  if (!f) return `<p class="lead">${sp ? `No scooter counts for ${clock(st.min)} on a ${DAYS[st.day]} yet.` : `No ${DAYS[st.day]} has been recorded yet.`}</p><p class="note">${sp ? `Recorded so far: ${clock(sp[0])} to ${clock(sp[1])}. ` : ''}Lime publishes only where scooters are now, so this day fills in as Fogline records it.</p>`;
  const net = H.map(h => [h, 0]); f.list.forEach(c => { if (c.hood != null && c.d) net[c.hood][1] += c.d; });
  net.sort((a, b) => b[1] - a[1]);
  const row = ([h, v]) => go('n=' + h.i, h.name, 'change in the past hour', (v > 0 ? '+' : '−') + num(Math.abs(v)), COL[v > 0 ? 'in' : 'out']);
  const up = net.filter(x => x[1] >= 1).slice(0, 5), down = net.filter(x => x[1] <= -1).slice(-5).reverse();
  return `<p class="lead">About ${num(f.total)} scooters were parked around ${clock(st.min)} on ${f.days === 1 ? `the one ${DAYS[st.day]}` : `the ${f.days} ${DAYS[st.day]}s`} recorded so far.</p>
    ${up.length ? `<h3>Filling up</h3><ul class="list">${up.map(row).join('')}</ul>` : ''}${down.length ? `<h3>Emptying out</h3><ul class="list">${down.map(row).join('')}</ul>` : ''}
    <p class="note">${f.change ? 'Changes come from rides and from Lime’s crews moving scooters.' : 'Filling and emptying colors appear once a full hour has been recorded.'}</p>`;
}
function pickScooter(s) {
  st.scoot = s; st.hood = null; if (location.hash !== '#scooters') history.replaceState(null, '', '#scooters');
  hoodState(); card(); $('card').scrollTop = 0; paint();
  folded(() => map.easeTo({center: s.pos, zoom: Math.max(map.getZoom(), 16), offset: wide() ? [-160, 0] : [0, -(innerHeight - 292) * .2], duration: calm ? 0 : 800}));
}
function scootCard(s) {
  const near = scoots.filter(x => x !== s && metres(x.pos, s.pos) < 150).length;
  return `<h2>Lime scooter</h2><p class="sub">${s.hood != null ? esc(H[s.hood].name) : 'San Francisco'}${st.pin ? `, ${walkMin(metres(st.pin, s.pos))} min walk from your pin` : ''}</p>
    ${s.gone ? '<p class="verdict">Gone from this spot. Someone may have just taken it.</p>' : ''}
    <div class="counts"><div><b>${miles(s).toFixed(1)}</b>miles left</div><div><b>${near}</b>more within 500 feet</div></div>
    <p class="note">Reported at ${s.pos[1].toFixed(5)}, ${s.pos[0].toFixed(5)}. Tall buildings can throw off a scooter’s GPS, so look around if you don’t see it. Unlock it in the Lime app.</p>
    <div class="acts"><a class="primary" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${s.pos[1]},${s.pos[0]}">Directions</a></div>`;
}
function scootHoodCard(h) {
  const mine = scoots?.filter(s => s.hood === h.i), low = mine?.filter(s => level(s) === 'empty').length;
  const rep = w => ['Lime', 'Spin'].map(o => `${o} ${num(city[w].hoods[h.i][o])}`).join(', ');
  return `<h2>${esc(h.name)}</h2><p class="sub">Lime scooters</p>
    ${mine ? `<div class="counts"><div><b>${num(mine.length)}</b>parked now</div><div><b>${num(mine.filter(s => miles(s) >= 10).length)}</b>with 10+ miles</div><div><b>${low}</b>nearly flat</div></div>` : ''}
    <h3>Reports in the last 12 months of records</h3><p class="note" style="margin:0">Complaints: ${rep('complaints')}<br>Citations: ${rep('citations')}</p>`;
}
$('now').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.scoot) pickScooter(listed[b.dataset.scoot][1]); else if (b.dataset.go) location.hash = b.dataset.go;
});

// ---------- cards ----------
function lastBike(s, v) {
  if (!v?.b || !s.am) return '';
  const t = q => { const i = s.am[q].findIndex(x => x >= v.b); return i < 0 ? null : 300 + i * 5; };
  const mid = t(0), busy = t(1);
  if (mid == null && busy == null) return `If ${v.b === 1 ? 'that bike is' : `those ${v.b} bikes are`} still there at 5 am, they usually last past 11 on a weekday.`;
  return `If ${v.b === 1 ? 'that bike is' : `those ${v.b} bikes are`} still there at 5 am on a weekday, the last one usually goes ${mid == null ? 'after 11 am' : 'by ' + clock(mid)}${busy != null && busy !== mid ? `, or ${clock(busy)} on a busy morning` : ''}.`;
}
const pc = p => p > .95 ? 'over 95%' : p < .05 ? 'under 5%' : Math.round(p * 20) * 5 + '%';
function outlook(s, v) {
  const past = docksAt(st.day, st.min)?.bikes(s.id) || [];
  if (!st.live) return past.length >= 3 ? `<h3>Will there be a bike?</h3><p class="note" style="margin:0">On ${past.length} recorded ${DAYS[st.day]}s around ${clock(st.min)}, there were usually ${past.sort((a, b) => a - b)[past.length >> 1]} bikes. It was empty on ${past.filter(x => !x).length || 'none'} of them.</p>` : '';
  if (!v?.on || s.days[st.day] < 4) return '';
  const rows = [30, 60, 120, 180].map(m => [m, forecast(s, v, st.day, st.min, m)]), col = p => COL[p >= .8 ? 'ok' : p >= .5 ? 'low' : 'empty'];
  return `<h3>Will there be a bike?</h3><table class="odds"><thead><tr><th>If you arrive at</th><th>A bike</th><th>An open dock</th></tr></thead><tbody>${rows.map(([m, f]) => `<tr><td>${clock(Math.round((st.min + m) / 5) * 5)}</td><td style="color:${col(f.bike)}">${pc(f.bike)}</td><td style="color:${col(f.dock)}">${pc(f.dock)}</td></tr>`).join('')}</tbody></table>
    <p class="note">Estimated from the bikes there now and how riders usually use this station. Restocking vans can change it.</p>`;
}
function stationCard(s) {
  const v = live?.get(s.uuid);
  const near = S.filter(x => x !== s && live?.get(x.uuid)?.on && live.get(x.uuid).b > 1).sort((a, b) => metres(s.pos, a.pos) - metres(s.pos, b.pos))[0];
  const o = at(s.f[st.day][0], st.min), i = at(s.f[st.day][1], st.min);
  return `<h2>${esc(s.name)}</h2><p class="sub">${esc(H[s.hood].name)}${s.kind === 'new' ? ', new station' : ''}</p>
    ${v ? `<div class="counts"><div><b>${v.b}</b>bikes now</div><div><b>${v.e}</b>electric</div><div><b>${v.d}</b>open docks</div></div>` : ''}
    ${v && !v.on ? '<p class="verdict">Not renting right now.</p>' : v && !v.b && near ? `<p class="verdict">Empty. ${esc(near.name)} has ${live.get(near.uuid).b}, ${walkMin(metres(s.pos, near.pos))} min away on foot.</p>` : ''}
    ${outlook(s, v)}
    <p class="note">${lastBike(s, v)}</p>
    ${s.days[st.day] ? `<h3>A typical ${DAYS[st.day]}</h3><div class="keys"><span><i style="background:var(--out)"></i>Leaving</span><span><i style="background:var(--in)"></i>Arriving</span></div>${dayCurve(s.f[st.day], st.min)}
    <p class="note">Around ${clock(st.min)}: ${o.toFixed(1)} leave and ${i.toFixed(1)} arrive per hour.</p>` : ''}
    ${s.to.length ? `<h3>Where people ride from here</h3><ul class="list">${s.to.slice(0, 5).map(([j, c, m]) => go('s=' + S[j].id, S[j].name, `usually ${m} min`, num(c), COL.ok)).join('')}</ul>` : ''}
    <div class="acts"><a class="primary" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${s.lat},${s.lon}">Directions</a><button data-share>Copy link</button></div>`;
}
function hoodCard(h) {
  const mine = S.filter(s => s.hood === h.i), v = mine.map(s => live?.get(s.uuid)).filter(x => x?.on);
  const to = city.hoodroutes.filter(r => r[0] === h.i && r[1] !== h.i).slice(0, 5);
  const rep = w => ['Lime', 'Spin', 'Lyft'].map(o => `${o} ${num(city[w].hoods[h.i][o])}`).join(', ');
  return `<h2>${esc(h.name)}</h2><p class="sub">${plural(h.stations, 'station')}, ${plural(h.docks, 'dock')}</p>
    ${v.length ? `<div class="counts"><div><b>${num(v.reduce((n, x) => n + x.b, 0))}</b>bikes now</div><div><b>${v.filter(x => !x.b).length}</b>empty stations</div><div><b>${num(h.out[0])}</b>rides a weekday</div></div>` : ''}
    ${to.length ? `<h3>Where people ride from here</h3><ul class="list">${to.map(([, j, c, m]) => go('n=' + j, H[j].name, `usually ${m} min`, num(c), COL.ok)).join('')}</ul>` : ''}
    <h3>Reports in the last 12 months of records</h3><p class="note" style="margin:0">Complaints: ${rep('complaints')}<br>Parking citations: ${rep('citations')}</p>
    ${h.stations ? '<div class="acts"><button class="primary" data-from>Get there from here</button><button data-share>Copy link</button></div>' : ''}`;
}
function card() {
  const s = st.sel != null ? S[st.sel] : null, h = st.hood != null ? H[st.hood] : null, c = $('card');
  const sc = scootMode() ? st.scoot : null;
  c.hidden = !s && !h && !sc;
  if (c.hidden) return;
  const y = c.scrollTop;
  c.innerHTML = '<button class="x" aria-label="Close">×</button>' + (sc ? scootCard(sc) : s ? stationCard(s) : gapMode() ? gapCard(h) : scootMode() ? scootHoodCard(h) : hoodCard(h));
  c.scrollTop = y;
}
$('card').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.matches('.x')) home();
  else if (t.dataset.go) location.hash = t.dataset.go;
  else if ('from' in t.dataset) { const h = H[st.hood]; setEnd('tf', h.name, h.c); location.hash = 'trip'; $('rail').classList.add('open'); $('tt').focus(); }
  else if ('share' in t.dataset) { try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast('Copy the address from your browser bar'); } }
});
let toastT;
function toast(m) { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, 3500); }

// On phones the panel folds away first, which changes the map's height; move the map once that has finished.
function folded(move) {
  const r = $('rail'), open = !wide() && r.classList.contains('open');
  if (!wide()) r.classList.remove('open');
  if (open) setTimeout(move, 350); else move();
}
function fit(pts, z = 15.5) {
  const b = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
  const move = () => map.fitBounds(b, {padding: wide() ? {top: 90, bottom: 90, left: 60, right: $('card').hidden ? 70 : 380} : {top: 80, bottom: 40, left: 40, right: 60}, maxZoom: z, duration: calm ? 0 : 1100});
  if (wide()) move(); else setTimeout(move, 350);   // the panel changes the map's height first
}

// ---------- links: #s=station  #n=neighborhood  #r=from,to  #city  #about ----------
function hoodState() { if (ready) H.forEach(h => map.setFeatureState({source: 'hoods', id: h.i}, {on: st.hood === h.i})); }
function route() {
  const h = decodeURIComponent(location.hash.slice(1)), sheet = $('sheet'), was = !sheet.hidden;
  const page = {events: eventsPage, city: cityPage, about: aboutPage}[h];
  sheet.hidden = !page;
  $('app').inert = !sheet.hidden;
  document.title = ({scooters: 'Scooters | Fogline', trip: 'Get me there | Fogline', gaps: 'Gaps | Fogline', events: 'Events | Fogline', city: 'The city in numbers | Fogline', about: 'About | Fogline'})[h] || 'Fogline';
  if (!sheet.hidden) { stop(); page(sheet, city, S, events); sheet.scrollTop = 0; sheet.querySelector('a').focus({preventScroll: true}); return; }
  if (was) sheet.replaceChildren();
  const [k, v = ''] = h.split('=');
  const m = {scooters: 'scoot', trip: 'trip', gaps: 'gaps'}[h] || (k === 's' || k === 'r' || k === 'e' || (k === 'n' && st.mode === 'trip') ? 'bike' : null);
  if (m) setMode(m);
  if (k === 'e' && st.event?.id !== v) return startEvent(v);
  if (h && h !== 'scooters') st.scoot = null;
  st.sel = k === 's' ? byId.get(v) ?? null : null;
  st.hood = k === 'n' && H[+v] ? +v : null;
  hoodState(); card(); $('card').scrollTop = 0;
  if (!ready) return;
  if (st.sel != null) {
    const s = S[st.sel], max = s.to[0]?.[1] || 1;
    document.title = `${s.name} | Fogline`;
    setLines(s.to.slice(0, 5).map(([j, c]) => line(s.pos, S[j].pos, COL.ok, 1 + c / max * 3.5)));
    if (st.reports) toggleReports(false);
    folded(() => map.easeTo({center: s.pos, zoom: Math.max(map.getZoom(), 14.4), offset: wide() ? [-160, 0] : [0, -(innerHeight - 292) * .2], duration: calm ? 0 : 900}));
  } else if (st.hood != null) {
    const x = H[st.hood], to = city.hoodroutes.filter(r => r[0] === x.i && r[1] !== x.i).slice(0, 5);
    document.title = `${x.name} | Fogline`;
    folded(() => recMode() && map.easeTo({center: x.c, zoom: 13.6, offset: wide() ? [-160, 0] : [0, -(innerHeight - 292) * .2], duration: calm ? 0 : 900}));
    setLines(st.reports || !bikeMode() ? [] : to.map(r => line(x.c, H[r[1]].c, COL.ok, 1 + r[2] / to[0][2] * 4)));
  } else if (k === 'r') {
    const [a, b] = v.split(',').map(x => S[byId.get(x)]);
    if (a && b) { setLines([line(a.pos, b.pos, '#edf3f0', 4)]); fit([a.pos, b.pos]); toast(`${a.name} to ${b.name}`); }
  } else if (!st.trip) setLines([]);
  paint();
}
addEventListener('hashchange', route);
addEventListener('keydown', e => { if (e.key === 'Escape' && e.target !== $('q')) home(); });

// ---------- time ribbon: the slider is the day's ride volume ----------
const DOW = d => d === 0 ? [0, 1, 2, 3, 4] : [d === 1 ? 5 : 6];
function skyline() {
  const c = $('skyline'), W = c.clientWidth, Hh = c.clientHeight, r = devicePixelRatio || 1;
  c.width = W * r; c.height = Hh * r;
  const g = c.getContext('2d'); g.scale(r, r);
  const w = DOW(st.day), prof = st.event ? st.event.city[0] : Array.from({length: 24}, (_, h) => w.reduce((n, d) => n + city.hourdow[d][h], 0) / w.length), max = Math.max(...city.hourdow.flat());
  const base = Hh - 16, n = Math.floor(W / 5), x0 = st.min / 1440 * W;
  for (let i = 0; i < n; i++) {
    const t = (i + .5) / n * 1440, sc = recMode() ? total(st.day, t) : 0;
    const h = recMode() ? (sc ? Math.min(1, sc / 3500) * (base - 3) : 1) : Math.max(1.5, Math.min(1, at(prof, t) / max) * (base - 3));
    g.fillStyle = i * W / n < x0 ? '#ff8a4c' : '#2f5559';
    g.fillRect(i * W / n, base - h, W / n - 1.5, h);
  }
  g.fillStyle = '#9db4b3'; g.font = '12px "Schibsted Grotesk", sans-serif'; g.textAlign = 'center';
  for (const h of [3, 6, 9, 12, 15, 18, 21]) if (W > 420 || h % 6 === 0) g.fillText(clock(h * 60), h / 24 * W, Hh - 2);
  g.fillStyle = '#edf3f0'; g.fillRect(x0 - 1, 0, 2, base);
}
function ribbon() {
  $('time').textContent = clock(st.live ? st.min : Math.floor(st.min / 5) * 5);
  document.querySelectorAll('#days button').forEach(b => { b.disabled = recMode() && b.dataset.d !== 'live' && !recorded(+b.dataset.d); b.title = b.disabled ? 'Not recorded yet' : ''; });
  $('day').textContent = st.live ? ((scootMode() ? scootFail : liveFail) ? 'Feed offline' : 'Live') : st.event ? new Date(st.event.date + 'T12:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'}) : ['Weekday', 'Saturday', 'Sunday'][st.day];
  $('slider').value = st.min; $('slider').setAttribute('aria-valuetext', `${clock(st.min)}, ${st.live ? 'live' : DAYS[st.day]}`);
  document.querySelectorAll('#days button').forEach(b => b.setAttribute('aria-pressed', !st.event && b.dataset.d === (st.live ? 'live' : String(st.day))));
  skyline();
}
function setTime(min, day = st.day) { st.live = false; st.need = null; marks(); st.min = min; st.day = day; if (st.reports) toggleReports(false); if (recMode()) st.scoot = null; else loadDay(); refresh(); }
function setLive() { stop(); st.event = null; if (location.hash.startsWith('#e=')) history.replaceState(null, '', location.pathname); if (st.reports) toggleReports(false); st.live = true; Object.assign(st, sfNow()); refresh(); }
function refresh() { ribbon(); panel(); legend(); card(); paint(); }
$('slider').oninput = e => { st.scoot = null; const p = st.playing; setTime(+e.target.value); st.playing = p; };
$('days').onclick = e => { const d = e.target.dataset.d; if (d === 'live') setLive(); else if (d) { st.event = null; setTime(st.min, +d); } if (location.hash.startsWith('#e=')) history.replaceState(null, '', location.pathname); };
new ResizeObserver(() => { map.resize(); skyline(); size(); }).observe($('stage'));

// ---------- riders ----------
const dayData = {}, cv = $('riders'), g = cv.getContext('2d');
function size() { const r = devicePixelRatio || 1; cv.width = cv.clientWidth * r; cv.height = cv.clientHeight * r; g.setTransform(r, 0, 0, r, 0, 0); }
const dayKey = () => st.event?.id || ['wd', 'sat', 'sun'][st.day];
function loadDay() {
  const k = dayKey();
  dayData[k] ??= json(`data/day-${k}.json`).then(rows => dayData[k] = rows.map(([t, d, a, b, e]) => ({t, d, e, a, b, f: arc(S[a].pos, S[b].pos)}))).catch(() => { delete dayData[k]; toast('Riders for this day could not load'); return []; });
  return dayData[k];
}
function riders() {
  g.clearRect(0, 0, cv.clientWidth, cv.clientHeight);
  const rows = dayData[dayKey()];
  if (st.live || st.reports || !bikeMode() || !Array.isArray(rows)) return;
  let lo = 0, hi = rows.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m].t < st.min - 120) lo = m + 1; else hi = m; }
  const big = Math.max(1.3, Math.min(3.5, (map.getZoom() - 10) * .8));
  g.lineCap = 'round';
  for (const [e, c] of [[0, '#edf3f0'], [1, '#ffd9a0']]) {
    const tail = new Path2D(), head = new Path2D();
    for (let i = lo; i < rows.length && rows[i].t <= st.min; i++) {
      const x = rows[i], u = (st.min - x.t) / x.d;
      if (u > 1 || x.e !== e) continue;
      const p = map.project(x.f(u)), q = map.project(x.f(Math.max(0, u - .14)));
      tail.moveTo(q.x, q.y); tail.lineTo(p.x, p.y); head.moveTo(p.x + big, p.y); head.arc(p.x, p.y, big, 0, 7);
    }
    g.globalAlpha = .38; g.strokeStyle = c; g.lineWidth = big; g.stroke(tail);
    g.globalAlpha = .95; g.fillStyle = c; g.fill(head);
  }
  g.globalAlpha = 1;
}
async function startEvent(id) {
  const e = events.find(x => x.id === id); if (!e) return home();
  stop(); st.sel = st.hood = null; hoodState();
  const w = new Date(e.date + 'T12:00').getDay(); e.dow = DAYS[w === 6 ? 1 : w === 0 ? 2 : 0] === 'weekday' ? new Date(e.date + 'T12:00').toLocaleDateString('en-US', {weekday: 'long'}) : DAYS[w === 6 ? 1 : 2];
  st.event = e; document.title = `${e.title} | Fogline`;
  setLines([]); setTime(Math.max(300, e.peak * 60 - 60), w === 6 ? 1 : w === 0 ? 2 : 0);
  if (e.c) fit([[e.c[0] - .016, e.c[1] - .011], [e.c[0] + .016, e.c[1] + .011]]); else whole();
  const rows = await loadDay();
  if (!e.f && rows.length) { e.f = S.map(() => [Array(24).fill(0), Array(24).fill(0)]); for (const r of rows) { e.f[r.a][0][Math.floor(r.t / 60)]++; e.f[r.b][1][Math.floor((r.t + r.d) / 60) % 24]++; } }
  if (st.event === e) { refresh(); toast('Press play to watch the day'); }
}
let last = 0, slow = 0;
function tick(now) {
  if (st.playing) {
    st.min = (st.min + Math.min(100, now - last) / 1000 * 20) % 1440;   // a day in 72 seconds
    const sp = recMode() && span(st.day);
    if (sp && (st.min > sp[1] || st.min < sp[0])) st.min = sp[0];
    ribbon();
    if (now - lastPaint > 220) paint();
    if (now - slow > 900) { slow = now; panel(); card(); }
  }
  last = now; riders(); requestAnimationFrame(tick);
}
const ICON = {play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z'};
function stop() { st.playing = false; $('play').querySelector('path').setAttribute('d', ICON.play); $('play').setAttribute('aria-label', 'Play the day'); }
$('play').onclick = () => {
  if (st.playing) return stop();
  if (recMode()) {
    const sp = span(st.day);
    if (!sp || sp[1] - sp[0] < 30) return toast(sp ? 'Only a few minutes are recorded so far. Try again in an hour or so.' : `No ${DAYS[st.day]} has been recorded yet`);
    if (st.live || st.min >= sp[1] || st.min < sp[0]) setTime(sp[0], st.day);
  } else if (st.live) setTime(5 * 60, st.day); else loadDay();
  st.playing = true; $('play').querySelector('path').setAttribute('d', ICON.pause); $('play').setAttribute('aria-label', 'Pause');
};

// ---------- filters, legend ----------
const drawFilters = () => $('filters').innerHTML = st.mode === 'trip' || gapMode() ? '' : !scootMode() ? Object.entries(NEEDS).map(([k, v]) => `<button data-k="${k}" aria-pressed="false" title="${v[1]}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${v[2]}"/></svg>${v[0]}</button>`).join('')
  : [5, 10, 15].map(m => `<button data-mi="${m}" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h15v8H3zM21 11v2M6 11v2M9 11v2M12 11v2"/></svg>${m}+ miles left</button>`).join('') + '<span class="sep"></span><button id="rep" aria-pressed="false" title="Complaints and citations for Lime, Spin and Lyft"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h3l3 12M11 18a2.5 2.5 0 1 0 0-.1M17 12v3M11 16h6M4 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0"/></svg>Reports by neighborhood</button>';
drawFilters();
$('filters').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'rep') { toggleReports(!st.reports); if (st.reports) { stop(); if (st.sel != null || st.scoot) home(); } }
  else if (b.dataset.mi) { if (st.reports) toggleReports(false); st.minMiles = st.minMiles === +b.dataset.mi ? 0 : +b.dataset.mi; if (!st.live) setLive(); }
  else { if (st.reports) toggleReports(false); st.need = st.need === b.dataset.k ? null : b.dataset.k; if (!st.live) setLive(); }
  marks(); refresh();
};
function marks() { document.querySelectorAll('#filters button').forEach(b => b.setAttribute('aria-pressed', b.id === 'rep' ? st.reports : b.dataset.mi ? st.minMiles === +b.dataset.mi : b.dataset.k === st.need)); }
function toggleReports(on) { st.reports = on; if (on) { st.need = null; setLines([]); whole(); } marks(); }
let legendKey = '';
function legend() {
  const key = st.reports ? `r${st.op}${st.what}` : st.mode + (st.live ? 'l' : 't');
  if (key === legendKey) return;
  legendKey = key;
  const i = (c, t, x = '') => `<span><i class="${x}" style="background:${c}"></i>${t}</span>`;
  const sel = (id, o, v) => `<select id="${id}" aria-label="${id === 'lo' ? 'Company' : 'Report type'}">${o.map(x => `<option${x === v ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
  $('legend').innerHTML = st.reports ? `<span>${sel('lo', ['Lime', 'Spin', 'Lyft'], st.op)} ${sel('lw', ['complaints', 'citations'], st.what)}</span>${i('#12302f', 'Few')}${i(OPC[st.op], 'Many')}`
    : gapMode() ? i(GAP.none[0], 'Neither nearby') + i(GAP.scoot[0], 'Only scooters') + i(GAP.bike[0], 'Only bikes') + i(GAP.both[0], 'Both')
    : scootMode() && st.live ? i(COL.empty, 'Under 3 miles left') + i(COL.low, '3 to 10') + i(COL.ok, '10 or more')
    : scootMode() ? i(COL.in, 'Gaining scooters') + i(COL.even, 'Steady') + i(COL.out, 'Losing scooters')
    : st.live ? i('', 'Empty', 'ring') + i(COL.low, '1 to 3 bikes') + i(COL.ok, '4 or more') + i(COL.full, 'No open docks')
    : i(COL.in, 'Gaining bikes') + i(COL.even, 'Even') + i(COL.out, 'Losing bikes');
}
$('legend').onchange = e => { st[e.target.id === 'lo' ? 'op' : 'what'] = e.target.value; refresh(); };

// ---------- search ----------
const hay = [...H.filter(h => h.stations).map(h => ({t: h.name, s: 'Neighborhood', go: 'n=' + h.i})), ...S.map(s => ({t: s.name, s: H[s.hood].name, go: 's=' + s.id, w: s.perday}))];
const norm = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\b(street|and|at|avenue|ave|st)\b/g, ' ').replace(/\s+/g, ' ').trim();
hay.forEach(x => x.n = norm(x.t));
// A text box with suggestions. onPick gets {go} for a station or neighborhood, or {addr} for text to look up.
function suggest(input, list, allow, onPick) {
  let hits = [], cur = -1;
  const draw = () => {
    list.hidden = !hits.length; input.setAttribute('aria-expanded', !!hits.length);
    list.innerHTML = hits.map((x, i) => `<li role="option" id="${list.id}${i}" data-i="${i}" aria-selected="${i === cur}">${esc(x.t)}<span>${esc(x.s)}</span></li>`).join('');
    input.setAttribute('aria-activedescendant', cur >= 0 ? list.id + cur : '');
  };
  const close = () => { hits = []; cur = -1; draw(); }, choose = x => { if (x) { close(); onPick(x); } };
  const look = () => {
    const raw = input.value.trim(), q = norm(raw), words = q.split(' ').filter(Boolean);
    hits = words.length ? hay.filter(x => allow(x) && words.every(w => x.n.includes(w))).sort((a, b) => (b.n.startsWith(q) - a.n.startsWith(q)) || (b.w || 999) - (a.w || 999)).slice(0, 7) : [];
    if (raw.length > 4) hits.push({t: `Look up “${raw}” as an address`, s: 'Sends this text to OpenStreetMap', addr: raw});
    cur = hits.length ? 0 : -1; draw();
  };
  input.addEventListener('input', look);
  input.addEventListener('focus', look);
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) { cur = (cur + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; draw(); } }
    else if (e.key === 'Enter' && hits.length) { e.preventDefault(); choose(hits[cur]); } else if (e.key === 'Escape') { e.stopPropagation(); close(); }
  });
  list.addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); choose(hits[+li.dataset.i]); } });
}
async function geocode(text) {
  const r = await json('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({format: 'jsonv2', limit: 1, countrycodes: 'us', bounded: 1, viewbox: [SF[0][0], SF[1][1], SF[1][0], SF[0][1]].join(), q: text}));
  return r[0] ? [+r[0].lon, +r[0].lat] : null;
}
suggest($('q'), $('hits'), x => !scootMode() && st.mode !== 'gaps' || x.go[0] === 'n', async x => {
  $('q').blur();
  if (x.go) { $('q').value = ''; location.hash = x.go; return; }
  try { const p = await geocode(x.addr); if (p) setPin(p); else toast('No San Francisco address matched that'); }
  catch { toast('Address search isn’t answering. Try a station or neighborhood.'); }
});

// ---------- get me there ----------
const ends = {tf: null, tt: null};
const placeOf = x => x.go[0] === 's' ? S[byId.get(x.go.slice(2))].pos : H[+x.go.slice(2)].c;
for (const id of ['tf', 'tt']) {
  suggest($(id), $(id + 'l'), () => true, x => { if (x.go) { $(id).value = x.t; ends[id] = {text: x.t, pos: placeOf(x)}; } else { $(id).value = x.addr; } if (id === 'tf') $('tt').focus(); });
}
const setEnd = (id, text, pos) => { $(id).value = text; ends[id] = {text, pos}; };
let tripRun = 0;
$('tripform').onsubmit = async e => {
  e.preventDefault();
  const run = ++tripRun, out = $('tripout'), say = t => { out.innerHTML = `<p class="note">${t}</p>`; };
  if (!$('tf').value.trim() || !$('tt').value.trim()) return say('Fill in both places to compare rides.');
  if (!live) return say('Live counts haven’t arrived yet. Try again in a moment.');
  say('Finding rides…'); $('tripform').querySelector('.primary').disabled = true;
  try {
    for (const id of ['tf', 'tt']) if (ends[id]?.text !== $(id).value) {
      const text = $(id).value, p = await geocode(text).catch(() => null);
      if (run !== tripRun) return;
      if (!p) { ends[id] = null; return say(`We couldn’t find “${esc(text)}” in San Francisco. Check the spelling, or pick a suggestion.`); }
      ends[id] = {text, pos: p}; if (id === 'tf') await new Promise(r => setTimeout(r, 1000));
    }
    const from = ends.tf.pos, to = ends.tt.pos;
    if (metres(from, to) < 150) return say('Those places are right next to each other. Walking is quickest.');
    st.trip = {from, to, opts: [], pick: null, walk: walkMin(metres(from, to))};
    await compare(from, to, {S, live, scoots, ...sfNow()}, opts => { if (run === tripRun && st.trip) { const first = !st.trip.opts.length; st.trip.opts = opts; if (st.trip.auto !== false) st.trip.pick = best(opts); drawTrip(); if (first) { if (!wide()) $('rail').classList.add('open'); fit([from, to]); } } });
  } finally { if (run === tripRun) $('tripform').querySelector('.primary').disabled = false; }
};
const best = opts => opts.filter(o => !o.none).reduce((a, b) => !a || b.total < a.total ? b : a, null)?.kind;
const RIDE = {ebike: ['Lyft e-bike', '#f29bd0'], classic: ['Lyft classic bike', '#8fb4ff'], scooter: ['Lime scooter', '#a6e05c']};
function profile(o) {
  if (!o.line || o.line.length < 4) return '';
  const lo = Math.min(...o.line), hi = Math.max(lo + 25, ...o.line), p = o.line.map((v, i) => `${(i / (o.line.length - 1) * 300).toFixed(1)},${(34 - (v - lo) / (hi - lo) * 30).toFixed(1)}`).join(' ');
  return `<svg class="hill" viewBox="0 0 300 36" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,36 ${p} 300,36" fill="${RIDE[o.kind][1]}" opacity=".3"/><polyline points="${p}" fill="none" stroke="${RIDE[o.kind][1]}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
function drawTrip() {
  const t = st.trip; if (!t) return;
  const steps = o => `<ol class="steps"><li><small>${o.walk[0]} min walk</small><b>${o.start ? esc(o.start.name) : 'Scooter on the street'}</b><small>${o.start ? `${o.left} ${o.kind === 'ebike' ? 'e-bike' : 'classic bike'}${o.left === 1 ? '' : 's'} there now` : `${miles(o.scoot).toFixed(1)} miles of battery left`}</small></li>
    <li><small>${o.ride} min ride, ${(o.dist / 1609).toFixed(1)} miles</small><b>${o.end ? esc(o.end.name) : 'Park near your destination'}</b><small>${o.end ? `${chance(o.dock).toLowerCase()} an open dock when you arrive, then ${o.walk[1]} min walk` : 'Lock it to a bike rack'}</small></li></ol>`;
  $('tripout').innerHTML = `<p class="lead" style="margin:18px 0 10px">${advice(t.opts)}</p>` + t.opts.map(o => o.none ? `<div class="opt off"><b>${RIDE[o.kind][0]}</b><small>${o.none}</small></div>`
    : `<div class="opt" data-on="${o.kind === t.pick}"><button type="button" data-kind="${o.kind}" aria-expanded="${o.kind === t.pick}"><i style="background:${RIDE[o.kind][1]}"></i><b>${RIDE[o.kind][0]}</b><strong>${o.total} min</strong><small>${o.climb != null ? `${Math.round(o.climb)} ft of climbing, steepest ${Math.round(o.steep)}%` : o.failed ? 'Estimated from distance' : 'Checking the hills…'}</small><em>$${o.cost.toFixed(2)}</em></button>${o.kind === t.pick ? profile(o) + steps(o) : ''}</div>`).join('')
    + `<p class="note">Walking the whole way takes about ${t.walk} min. Times are estimates. Prices are pay-as-you-go before tax: Lyft’s come from its live feed, and Lime’s is $${price.scooter[0]} plus $${price.scooter[1]} a minute as reported in November 2026, so check the app.</p>`;
  const o = t.opts.find(x => x.kind === t.pick);
  if (o && ready) {
    setLines([{type: 'Feature', properties: {c: RIDE[o.kind][1], w: 4.5}, geometry: {type: 'LineString', coordinates: o.path || [o.on, o.off]}}]);
    map.getSource('walks').setData(fc([[t.from, o.on], [o.off, t.to]].map(c => ({type: 'Feature', properties: {}, geometry: {type: 'LineString', coordinates: c}}))));
  }
  paint();
}
$('tripout').onclick = e => { const b = e.target.closest('[data-kind]'); if (b) { st.trip.auto = false; st.trip.pick = b.dataset.kind; drawTrip(); } };
function clearTrip() { tripRun++; st.trip = null; $('tripout').replaceChildren(); $('tripform').querySelector('.primary').disabled = false; if (ready) map.getSource('walks').setData(fc([])); }

let pinMark;
function setPin(p) {
  st.pin = p; pinMark?.remove();
  const el = document.createElement('div'); el.className = 'pin';
  pinMark = new maplibregl.Marker({element: el}).setLngLat(p).addTo(map);
  st.scoot = null; home(); setLive();
  map.easeTo({center: p, zoom: 15, duration: calm ? 0 : 1000}); $('rail').classList.add('open');
}
$('nearme').onclick = () => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => {
  const c = [p.coords.longitude, p.coords.latitude];
  if (c[0] < SF[0][0] || c[0] > SF[1][0] || c[1] < SF[0][1] || c[1] > SF[1][1]) toast('You’re outside San Francisco, so there’s nothing nearby to show'); else setPin(c);
}, () => toast('Couldn’t get your location. Search an address instead.')) : toast('This browser can’t share a location');
$('logo').onclick = whole;
// ---------- bikes or scooters ----------
function setMode(m) {
  if (st.mode === m) return;
  stop();
  Object.assign(st, {mode: m, live: true, sel: null, scoot: null, event: null, need: null, minMiles: 0, reports: false}, sfNow());
  clearTrip(); $('trip').hidden = m !== 'trip'; $('find').hidden = !scootMode(); $('now').hidden = m === 'trip';
  $('app').classList.toggle('tripmode', m === 'trip'); $('rail').classList.remove('open'); $('rail').scrollTop = 0;
  $('q').placeholder = recMode() ? 'Neighborhood or address' : 'Station, neighborhood or address';
  document.querySelectorAll('#mode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m));
  setLines([]); drawFilters(); refresh(); poll();
}
$('mode').onclick = e => { const m = e.target.dataset.m; if (!m || m === st.mode) return; setMode(m); home(); };
$('tfme').onclick = () => navigator.geolocation?.getCurrentPosition(p => { setEnd('tf', 'My location', [p.coords.longitude, p.coords.latitude]); $('tt').focus(); }, () => toast('Couldn’t get your location. Type an address instead.'));
$('findme').onclick = () => $('nearme').click();
$('grab').onclick = () => $('rail').classList.toggle('open');

refresh(); size(); requestAnimationFrame(tick);
poll(); setInterval(() => { if (!document.hidden) poll(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() / 1000 - (scootMode() ? scootAt : liveAt) > 70) poll(); });
