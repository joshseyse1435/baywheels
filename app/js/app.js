import {$, esc, num, plural, clock, metres, walkMin, at, sfNow, DAYS, NEEDS, AMOUNTS, OPC} from './util.js';
import {dayCurve} from './charts.js';
import {hoodFinder, liveScooters, same, miles, level, total, frame, scootLog, useHoods} from './scooters.js';
import {docksAt, docksOn, dockLog} from './docks.js';
import {loadRides, got, NONE} from './days.js';
import {drawCalendar, long} from './calendar.js';
import {forecast, chance} from './forecast.js';
import {makeScene, groundFrom, seaLevel, TALL} from './scene.js';
import {answer, morning, recallMine, saveMine} from './mine.js';
import {arrival, rideMin, status, news, allow, notify} from './commute.js';
import {makeStory, seenStory} from './story.js';
import {compare, advice, price} from './trip.js';
import {cityPage, aboutPage} from './city.js';

const GBFS = 'https://gbfs.lyft.com/gbfs/2.3/bay/en/';
const COL = {empty: '#ff5a36', low: '#ffc24b', ok: '#54e0b5', full: '#8fb4ff', out: '#ff8a4c', in: '#8fb4ff', even: '#c9d6d2', off: '#5b7475'};
const LIME = '#b9f26a';
const SF = [[-122.517, 37.706], [-122.355, 37.835]];
const narrow = matchMedia('(max-width:860px) and (min-height:501px),(max-width:600px)');   // same as the phone layout in style.css
const wide = () => !narrow.matches, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const json = (u, o) => fetch(u, o).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

const [S, city, hoods, dem, style] = await Promise.all([json('data/stations.json'), json('data/city.json'), json('data/hoods.json'), json('data/ground.json'),
  json('https://tiles.openfreemap.org/styles/dark')]).catch(e => { $('now').textContent = 'The map could not load. Check your connection and refresh.'; throw e; });
const byId = new Map(S.map((s, i) => [s.id, i]));
S.forEach((s, i) => { s.i = i; s.name = s.name.replace(/ - Two Segments$/, ''); s.pos = [s.lon, s.lat]; });
const H = city.hoods;
hoods.features.forEach((f, i) => { H[i].i = i; H[i].c = f.properties.c; });

const hoodOf = hoodFinder(hoods.features); useHoods(hoodOf);
let scoots = null, scootAt = 0, scootFail = false;
const st = {mode: 'bike', minMiles: 0, scoot: null, live: true, date: null, ...sfNow(), need: {}, reports: false, what: 'complaints', op: 'Lime', sel: null, hood: null, trip: null, pin: null, playing: false};
const scootMode = () => st.mode === 'scoot';
const bikeMode = () => st.mode === 'bike';
const HASH = {bike: '', scoot: '#scooters', trip: '#trip'};
const home = () => { const t = HASH[st.mode]; if (location.hash === t) { st.scoot = null; route(); } else location.hash = t; };
let live = null, liveAt = 0, liveFail = false, loose = [], ready = false;

// ---------- map ----------
const tint = {background: ['background-color', '#0d2427'], water: ['fill-color', '#06151a'], landuse_park: ['fill-color', '#12332f'],
  landcover_wood: ['fill-color', '#12332f'], landuse_residential: ['fill-color', '#0d2427'], building: ['fill-color', '#15343a']};
style.layers = style.layers.filter(l => l.source !== 'ne2_shaded' && !/^(boundary|road_oneway|place_(state|country|city|town|village))/.test(l.id));
for (const l of style.layers) {
  l.paint ??= {};
  if (tint[l.id]) l.paint = {[tint[l.id][0]]: tint[l.id][1]};
  else if (l.type === 'line' && l['source-layer'] === 'transportation') l.paint['line-color'] = /major|motorway/.test(l.id) ? '#1f4146' : '#15343a';
  else if (l.type === 'symbol') { l.paint['text-color'] = '#8ca5a4'; l.paint['text-halo-color'] = '#0a1c1f'; }
}
seaLevel(maplibregl);
const ground = groundFrom(dem);
const HOME = () => scootMode() ? {...map.cameraForBounds(SF, {padding: wide() ? {top: 70, bottom: 30, left: 30, right: 30} : {top: 64, bottom: 10, left: 6, right: 6}, bearing: 0}), pitch: 0, bearing: 0} : VIEW();
const VIEW = () => ({center: wide() ? [-122.4165, 37.7815] : [-122.422, 37.776], zoom: !wide() ? 11.9 : innerHeight > 500 ? 13 : 12, pitch: 64, bearing: 32});
const tilt = p => scootMode() ? 0 : p;
const map = new maplibregl.Map({container: 'map', style, ...VIEW(), minZoom: 10.5, maxZoom: 18, maxPitch: 78, antialias: true,
  maxBounds: [[-122.75, 37.6], [-122.1, 37.95]], attributionControl: false});
const scene = makeScene(map, ground);
map.addControl(new maplibregl.AttributionControl({compact: false}));
map.addControl(new maplibregl.NavigationControl({visualizePitch: true}), 'bottom-right');
const whole = () => map.easeTo({...HOME(), duration: calm ? 0 : 1400});
map.addControl({onAdd() {
  const d = document.createElement('div'); d.className = 'maplibregl-ctrl maplibregl-ctrl-group home';
  d.innerHTML = '<button type="button" aria-label="Show the whole city" title="Show the whole city"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button><button type="button" aria-label="Turn the map" title="Turn the map"><svg viewBox="0 0 24 24"><path d="M20 12a8 5 0 1 1-3-3.900M17 4v4.200h-4"/></svg></button><button type="button" class="near" aria-label="Near me"><svg viewBox="0 0 24 24"><path d="M12 2v4M12 18v4M2 12h4M18 12h4M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0z"/></svg></button>';
  const [a, b, c] = d.children;
  b.className = 'turn'; a.onclick = whole; b.onclick = () => map.easeTo({bearing: map.getBearing() + 60, pitch: Math.max(map.getPitch(), 55), duration: calm ? 0 : 1600}); c.onclick = () => $('nearme').click(); return this.el = d;
}, onRemove() { this.el.remove(); }}, 'bottom-right');
const fc = features => ({type: 'FeatureCollection', features});
const pt = (c, properties, id) => ({type: 'Feature', id, properties, geometry: {type: 'Point', coordinates: c}});

map.once('style.load', () => {   // not 'load': our towers must appear even if the background map's server is down
  const label = style.layers.find(l => l.type === 'symbol')?.id, road = style.layers.find(l => l['source-layer'] === 'transportation')?.id;
  const relief = {type: 'raster-dem', tiles: ['dem://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: 256, maxzoom: 13, bounds: [-122.85, 37.45, -122.0, 38.05], attribution: '<a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a>'};
  map.addSource('dem', relief); map.addSource('shade', relief);
  map.setTerrain({source: 'dem', exaggeration: TALL});
  map.addLayer({id: 'relief', type: 'hillshade', source: 'shade', paint: {'hillshade-shadow-color': '#030d10', 'hillshade-highlight-color': '#3d7a78', 'hillshade-accent-color': '#0a2023', 'hillshade-exaggeration': .55}}, road);
  map.setSky({'sky-color': '#0a2230', 'horizon-color': '#4d7f86', 'fog-color': '#1a3d45', 'fog-ground-blend': .72, 'horizon-fog-blend': .7, 'sky-horizon-blend': .9, 'atmosphere-blend': 0});
  map.setLight({anchor: 'map', position: [1.3, 215, 45], color: '#d5f2ec', intensity: .5});
  map.addSource('hoods', {type: 'geojson', data: hoods});
  map.addLayer({id: 'hood-fill', type: 'fill', source: 'hoods', paint: {'fill-color': '#2a6a69', 'fill-opacity': ['case', ['boolean', ['feature-state', 'on'], false], .5, .05]}}, label);
  map.addLayer({id: 'hood-line', type: 'line', source: 'hoods', paint: {'line-color': '#4b8284', 'line-width': ['case', ['boolean', ['feature-state', 'on'], false], 2.5, .5]}}, label);
  for (const id of ['walks', 'lines', 'stations']) map.addSource(id, {type: 'geojson', data: fc([])});
  map.addLayer({id: 'walks', type: 'line', source: 'walks', layout: {'line-cap': 'round'}, paint: {'line-color': '#edf3f0', 'line-width': 3, 'line-dasharray': [.1, 2]}});
  map.addLayer({id: 'lines', type: 'line', source: 'lines', layout: {'line-cap': 'round', 'line-join': 'round'}, paint: {'line-color': ['get', 'c'], 'line-width': ['get', 'w']}});
  // far away: only tall buildings, from our own file. Closer in: every building, from the map tiles.
  const wall = (h, min) => ({'fill-extrusion-color': ['interpolate', ['linear'], h, 0, '#1a4147', 50, '#2a656b', 120, '#4b979b', 260, '#8fd6d3'], 'fill-extrusion-opacity': .93, 'fill-extrusion-height': h, 'fill-extrusion-base': min, 'fill-extrusion-vertical-gradient': true});
  map.addSource('towers', {type: 'geojson', data: fc([])});
  map.addLayer({id: 'towers', type: 'fill-extrusion', source: 'towers', maxzoom: 14, paint: wall(['get', 'h'], ['get', 'b'])});
  map.addLayer({id: 'b3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14, paint: wall(['coalesce', ['get', 'render_height'], 6], ['coalesce', ['get', 'render_min_height'], 0])});
  json('data/towers.json').then(t => map.getSource('towers').setData(fc(t.map(([h, b, ring]) => ({type: 'Feature', properties: {h, b}, geometry: {type: 'Polygon', coordinates: [[...ring, ring[0]]]}}))))).catch(() => {});
  // scooters: a glow from far away, single lights up close, and rings where recorded counts changed
  map.addSource('scoots', {type: 'geojson', data: fc([])});
  const zoom = (...z) => ['interpolate', ['exponential', 1.5], ['zoom'], ...z];
  map.addLayer({id: 'sc-heat', type: 'heatmap', source: 'scoots', paint: {'heatmap-weight': ['get', 'w'], 'heatmap-radius': zoom(10, 10, 12, 24, 14, 60, 16, 130), 'heatmap-intensity': zoom(10, .1, 12, .16, 14, .3),
    'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(60,110,30,0)', .12, 'rgba(70,125,40,.22)', .4, 'rgba(120,190,55,.5)', .75, 'rgba(185,242,106,.78)', 1, 'rgba(243,255,214,.95)'], 'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 13.4, .95, 15.6, .12]}}, label);
  map.addLayer({id: 'sc-move', type: 'circle', source: 'scoots', filter: ['has', 'd'], paint: {'circle-color': ['get', 'c'], 'circle-opacity': .3, 'circle-stroke-color': ['get', 'c'], 'circle-stroke-width': 1.6, 'circle-radius': zoom(10, ['*', ['get', 'd'], 1.1], 12, ['*', ['get', 'd'], 2.6], 16, ['*', ['get', 'd'], 16])}}, label);
  map.addLayer({id: 'sc-halo', type: 'circle', source: 'scoots', filter: ['has', 'i'], paint: {'circle-color': ['get', 'c'], 'circle-blur': 1, 'circle-opacity': .34, 'circle-radius': zoom(11, 3, 14, 11, 17, 26)}}, label);
  map.addLayer({id: 'sc-dot', type: 'circle', source: 'scoots', filter: ['has', 'i'], layout: {'circle-sort-key': ['get', 'o']}, paint: {'circle-color': ['get', 'c'], 'circle-radius': zoom(11, ['case', ['get', 'sel'], 6, 1], 14, ['case', ['get', 'sel'], 8, 3.2], 17, ['case', ['get', 'sel'], 11, 7]),
    'circle-stroke-color': ['case', ['get', 'sel'], '#ffffff', '#0a1c1f'], 'circle-stroke-width': ['case', ['get', 'sel'], 3, 0]}});
  map.addLayer(scene.layer);
  map.addLayer({id: 'names', type: 'symbol', source: 'stations', minzoom: 14.6, layout: {'text-field': ['get', 'name'], 'text-size': 12.5, 'text-offset': [0, .8], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'], 'text-optional': true},
    paint: {'text-color': '#edf3f0', 'text-halo-color': '#0a1c1f', 'text-halo-width': 1.4}});
  // If someone pinches while the camera is still swinging overhead, finish the swing once they let go.
  map.on('moveend', () => setTimeout(() => {
    if (!isFlat || map.isMoving() || !map.getMaxPitch()) return;
    if (map.getPitch() > .01 || Math.abs(map.getBearing()) > .01) map.easeTo({pitch: 0, bearing: 0, duration: 500}); else map.setMaxPitch(0);
  }, 60));
  // A trackpad pinch sends far smaller steps than a scroll, so give it more zoom per step.
  map.getCanvasContainer().addEventListener('wheel', e => map.scrollZoom.setZoomRate(e.ctrlKey ? 1 / 30 : 1 / 100), {capture: true, passive: true});
  let hover = 0;
  map.on('mousemove', e => { if (performance.now() - hover < 50 || map.isMoving()) return; hover = performance.now(); map.getCanvas().style.cursor = hitAt(e.point) ? 'pointer' : ''; });
  const hitAt = p => {
    if (!scootMode()) return scene.pick(p);
    const f = map.queryRenderedFeatures([[p.x - 8, p.y - 8], [p.x + 8, p.y + 8]], {layers: ['sc-dot']}).map(f => shown[f.properties.i]).filter(Boolean), c = map.unproject(p).toArray();
    return f.length ? {scoot: f.sort((a, b) => metres(a.pos, c) - metres(b.pos, c))[0]} : null;
  };
  map.on('click', e => {
    if (st.telling) return;
    const hit = st.reports || st.mode === 'trip' ? null : hitAt(e.point);
    if (hit?.scoot) return pickScooter(hit.scoot);
    if (hit?.s != null) { location.hash = 's=' + S[hit.s].id; return; }
    if (st.mode === 'trip') return;
    const h = map.queryRenderedFeatures(e.point, {layers: ['hood-fill']})[0];
    if (h) { st.scoot = null; location.hash = 'n=' + h.id; } else home();
  });
  // the first view shifts once the hills arrive, so settle into it, unless someone has already moved the map
  let touched = false; for (const t of ['mousedown', 'touchstart', 'wheel']) map.once(t, () => touched = true);
  map.once('idle', () => { if (!touched && !location.hash && bikeMode()) { if (mine) flyMine(); else whole(); } });
  ready = true; flat(scootMode(), true); flag();
  if (!location.hash && !mine && !calm && !seenStory()) history.replaceState(null, '', '#story');
  route(); paint();
});

// ---------- what each station looks like at the chosen time ----------
const usual = (s, k) => at(s.f[st.day][k], st.min);
// A picked date with published rides uses its own; typical days replay one real Wednesday, Saturday or Sunday.
const rideDay = () => st.date || city.replay[['wd', 'sat', 'sun'][st.day]];
const flows = () => st.date && got(st.date)?.flow, flowAt = (s, k) => { const f = flows(); return f ? at(f[s.i][k], st.min) : usual(s, k); };
// Bikes on show are counts: live now, or recorded on a date whose rides aren't published yet.
const counted = () => st.live || (!!st.date && !published(st.date));
// k: color, h: tower height in metres, r: its radius
function state(s) {
  if (counted()) {
    const x = st.live ? null : docksOn(st.date, st.min)?.[s.id], v = st.live ? live?.get(s.uuid) : x && {b: x[0], d: x[1], on: true};
    if (!v || !v.on) return {k: 'off', h: 8, r: 14};
    return {k: !v.b ? 'empty' : !v.d ? 'full' : v.b <= 3 ? 'low' : 'ok', h: v.b ? 16 + v.b * 10 : 16, r: 17};
  }
  if (st.date && !flows()) return {k: 'off', h: 8, r: 14};
  const o = flowAt(s, 0), i = flowAt(s, 1), sum = o + i, bal = sum ? (i - o) / sum : 0;
  return {k: sum < .3 ? 'off' : bal > .15 ? 'in' : bal < -.15 ? 'out' : 'even', h: 10 + sum * 16, r: sum < .3 ? 11 : 17};
}
// Does a station have what the chosen filter asks for?
const needs = () => Object.keys(NEEDS).filter(k => st.need[k]);   // st.need: {ebikes: 2, docks: 4} means at least that many of each
const meets = s => { const ks = needs(); if (!ks.length || !st.live) return true; const v = live?.get(s.uuid); return !!v?.on && ks.every(k => NEEDS[k][2](v) >= st.need[k]); };
let lastPaint = 0, shown = [];
function paint() {
  if (!ready) return;
  lastPaint = performance.now();
  let cols = [], names = [], lights = [];
  if (st.mode === 'trip') {
    const o = st.trip?.opts.find(x => x.kind === st.trip.pick && !x.none), add = (key, pos, name, c, h) => { cols.push({key, pos, h, r: 20, c, dumb: true}); names.push(pt(pos, {name})); };
    if (o) { const c = RIDE[o.kind][1]; if (o.start) add('a', o.start.pos, o.start.name, c, 170); if (o.scoot) add('a', o.on, 'Lime scooter', c, 170); if (o.end) add('b', o.end.pos, o.end.name, c, 170); add('f', st.trip.from, 'Start', '#edf3f0', 90); add('t', st.trip.to, 'Destination', '#edf3f0', 90); }
  } else if (st.reports) cols = [];
  else if (scootMode()) {
    if (st.live) {
      shown = scoots ? scoots.filter(s => miles(s) >= st.minMiles) : [];
      if (st.scoot && !shown.includes(st.scoot)) shown.push(st.scoot);
      lights = shown.map((s, i) => pt(s.pos, {i, w: 1, o: s === st.scoot ? 2 : level(s) === 'empty' ? 1 : 0, sel: s === st.scoot, c: s === st.scoot ? '#ffffff' : level(s) === 'empty' ? COL.empty : LIME}));
    } else lights = (frame(recDay(), st.min)?.list || []).map(c => { const move = c.d != null && Math.abs(c.d) >= 1; return pt(c.pos, {w: c.n, ...(move && {d: Math.sqrt(Math.abs(c.d)), c: COL[c.d > 0 ? 'in' : 'out']})}); });
  } else {
    cols = S.map(s => { const v = state(s), sel = st.sel === s.i, on = sel || meets(s); return {key: s.i, s: s.i, pos: s.pos, h: on ? v.h : 6, r: sel ? 24 : on ? v.r : 11, c: sel ? '#ffffff' : on ? COL[v.k] : '#33595c'}; });
    names = S.filter(meets).map(s => pt(s.pos, {name: s.name}));
    if (st.live && needs().every(k => k === 'ebikes' && st.need[k] === 1)) cols.push(...loose.map(p => ({key: p.join(), pos: p, dumb: true, h: 12, r: 5, c: '#8fb0ad'})));
  }
  scene.columns(cols); map.getSource('stations').setData(fc(names)); map.getSource('scoots').setData(fc(lights));
  const rows = st.reports && city[st.what].hoods, max = rows && Math.max(...rows.map(r => r[st.op])) || 1, on = ['boolean', ['feature-state', 'on'], false];
  map.setPaintProperty('hood-fill', 'fill-color', rows ? ['interpolate', ['linear'], ['at', ['id'], ['literal', rows.map(r => Math.sqrt(r[st.op] / max))]], 0, '#12302f', 1, OPC[st.op]] : '#2a6a69');
  map.setPaintProperty('hood-fill', 'fill-opacity', rows ? .72 : ['case', on, scootMode() ? .3 : .5, .05]);
}
const recDay = () => st.date || st.day;
// Scooters lie flat and are seen from straight above. Everything else stands up.
let flatT, isFlat = null;
function flat(on, now) {
  if (!ready || on === isFlat) return;
  isFlat = on; clearTimeout(flatT);
  const show = v => { for (const l of ['towers', 'b3d', 'relief']) map.setLayoutProperty(l, 'visibility', v ? 'visible' : 'none'); }, dim = o => { for (const l of ['towers', 'b3d']) map.setPaintProperty(l, 'fill-extrusion-opacity', o); };
  $('app').classList.toggle('flat', on);
  for (const l of ['sc-heat', 'sc-move', 'sc-halo', 'sc-dot']) map.setLayoutProperty(l, 'visibility', on ? 'visible' : 'none');   // the lights can take seconds to clear by themselves
  map.stop();   // end any pinch or drag first: the map library loses its place if the hills change under one
  if (on) {
    map.setTerrain(null); dim(0); map.dragRotate.disable(); map.touchZoomRotate.disableRotation(); map.touchPitch.disable();
    if (now || calm) { show(false); map.setMaxPitch(0); } else flatT = setTimeout(() => show(false), 600);
  } else { map.touchPitch.enable(); map.setMaxPitch(78); map.setTerrain({source: 'dem', exaggeration: TALL}); show(true); dim(.93); map.dragRotate.enable(); map.touchZoomRotate.enableRotation(); }
}
const line = (a, b, c, w) => ({a, b, c, w});
// Arcs fly over the city; a trip's real street route is drawn on the ground.
const setArcs = l => ready && scene.arcs(l);
const setLines = l => ready && map.getSource('lines').setData(fc(l));

// ---------- live feed ----------
let logged = {scoot: 0, bike: 0};
const log = () => scootMode() ? scootLog : dockLog;
// Recorded days load in the background; the page redraws when they arrive.
async function recall() {
  const l = log(), day = recDay();
  try { if (await l.ensure(day) && l === log() && day === recDay()) refresh(); } catch { if (l === scootLog && !st.live) toast('The recordings could not load. Try again in a minute.'); }
}
async function loadLog() {
  const l = log(), m = st.mode; if (l !== scootLog && !['localhost', '127.0.0.1'].includes(location.hostname)) return;   // dock counts are only on the computer that recorded them
  if (m === 'trip' || Date.now() - logged[m] < 290000) return;
  logged[m] = Date.now();
  try { await l.load(); } catch { if (l === scootLog) logged[m] -= 235000; return; }   // look again in a minute
  if (l !== log()) return;
  if (!$('cal').hidden) openCal(); ribbon(); recall();
}
async function pollScooters() {
  try {
    const d = await liveScooters(hoodOf);
    scoots = d.list; scootAt = d.at; scootFail = false;
    if (st.scoot) { const s = same(scoots, st.scoot); if (s) st.scoot = s; else st.scoot.gone = true; }
  } catch { scootFail = true; }
  if (!scootMode()) return;
  if (st.live) Object.assign(st, sfNow());
  if (st.live || !st.playing) refresh();
}
async function poll() {
  loadLog();
  if (!bikeMode()) await pollScooters();
  if (scootMode() && !watching()) return;   // an alert needs bike counts whatever is on screen
  try {
    const [a, b] = await Promise.all([json(GBFS + 'station_status.json', {cache: 'no-store'}), json(GBFS + 'free_bike_status.json', {cache: 'no-store'})]);
    live = new Map(a.data.stations.map(x => [x.station_id, {b: x.num_bikes_available, e: x.num_ebikes_available || 0, d: x.num_docks_available, on: x.is_installed && x.is_renting}]));
    loose = b.data.bikes.filter(x => !x.is_disabled && !x.is_reserved && x.lon > SF[0][0] && x.lon < SF[1][0] && x.lat > SF[0][1] && x.lat < SF[1][1]).map(x => [x.lon, x.lat]);
    liveAt = a.last_updated; liveFail = false;
  } catch { liveFail = true; }
  if (st.live && !scootMode()) { Object.assign(st, sfNow()); refresh(); }
  checkWatch();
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
  else if (scootMode()) h = scootPanel();
  else if (st.live) {
    if (!live) h = `<p class="lead">${liveFail ? 'The live feed isn’t answering. Trying again every minute. Typical days still work below.' : 'Counting bikes…'}</p>`;
    else {
      const on = S.filter(s => live.get(s.uuid)?.on), b = on.reduce((n, s) => n + live.get(s.uuid).b, 0), empty = on.filter(s => !live.get(s.uuid).b);
      const pick = on.filter(meets), ks = needs(), need = NEEDS[ks[0]], amount = need ? s => need[2](live.get(s.uuid)) : s => live.get(s.uuid).b;
      const V = s => live.get(s.uuid), from = st.pin;
      const good = pick.filter(s => amount(s) > (from || need ? 0 : 3)).sort((x, y) => from ? metres(st.pin, x.pos) - metres(st.pin, y.pos) : amount(y) - amount(x)).slice(0, 5);
      const dry = need ? [] : pick.filter(s => !V(s).b).sort((x, y) => y.perday - x.perday).slice(0, 5);
      h = `<p class="lead">${num(b)} bikes are docked in San Francisco right now, and ${num(loose.length)} more are parked on the street. ${plural(empty.length, 'station')} ${empty.length === 1 ? 'is' : 'are'} empty.</p>
        ${need ? `<p class="note">${pick.length ? `${plural(pick.length, 'station')} ${pick.length === 1 ? 'has' : 'have'}` : 'No station has'} ${ks.map(atLeast).join(', ')} right now.${pick.length ? '' : ' Try a lower number.'}</p>` : ''}${good.length ? `<h3>${from ? (need ? 'Closest matches to you' : 'Closest bikes to you') : ks.length > 1 ? 'Best matches' : need ? need[3] : 'Plenty of bikes'}</h3><ul class="list">${good.map(s => go('s=' + s.id, s.name, from ? `${walkMin(metres(st.pin, s.pos))} min walk` : ks.length > 1 ? ks.map(k => plural(NEEDS[k][2](V(s)), NEEDS[k][0])).join(', ') : H[s.hood].name, amount(s), COL[amount(s) > 3 ? 'ok' : 'low'])).join('')}</ul>` : ''}
        ${dry.length ? `<h3>Popular but empty</h3><ul class="list">${dry.map(s => go('s=' + s.id, s.name, H[s.hood].name, 0, COL.empty)).join('')}</ul>` : ''}
        <p class="note">${liveFail ? 'Live feed interrupted. Showing' : 'Counts from'} ${new Date(liveAt * 1000).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles'})}.</p><p><a href="#story">Watch the city’s day in one minute</a></p>`;
    }
  } else {
    const w = st.day ? [st.day === 1 ? 5 : 6] : [0, 1, 2, 3, 4], rate = at(city.hourdow[w[0]].map((_, i) => w.reduce((n, d) => n + city.hourdow[d][i], 0) / w.length), st.min);
    const known = !st.date || flows(), real = st.date && docksOn(st.date, st.min), net = known ? S.map(s => [s, flowAt(s, 1) - flowAt(s, 0)]).sort((a, b) => b[1] - a[1]) : [];
    const row = ([s, v]) => go('s=' + s.id, s.name, H[s.hood].name, (v > 0 ? '+' : '−') + Math.abs(v).toFixed(st.date ? 0 : 1), COL[v > 0 ? 'in' : 'out']), least = st.date ? .95 : .05;
    const v = Object.values(real || {}), docked = v.reduce((n, x) => n + x[0], 0), dry = v.filter(x => !x[0]).length;
    const d = st.date && city.daily.find(x => x[0] === st.date), same = d && city.daily.filter(x => x[0] !== d[0] && !city.holidays.includes(x[0]) && new Date(x[0] + 'T12:00').getDay() === new Date(d[0] + 'T12:00').getDay()).map(x => x[1]).sort((a, b) => a - b), mid = same?.[same.length >> 1], ch = d && Math.round((d[1] / mid - 1) * 100), dow = d && new Date(d[0] + 'T12:00').toLocaleDateString('en-US', {weekday: 'long'});
    const out = got(st.date)?.rides.filter(x => x.t <= st.min && x.t + x.d >= st.min).length;
    h = (!st.date ? `<p class="lead">Around ${clock(st.min)} on a typical ${DAYS[st.day]}, people start about ${num(rate)} bike rides an hour.</p>`
      : `<h2>${long(st.date)}</h2><p class="lead" style="margin-top:8px">${d ? `People took ${num(d[1])} rides, ${Math.abs(ch) < 3 ? 'about the same as' : `${Math.abs(ch)}% ${ch > 0 ? 'more' : 'fewer'} than`} a typical ${dow}.${d[2] >= 5 ? ` It rained ${(d[2] / 25.4).toFixed(1)} inches.` : ''}` : real ? `${num(docked)} bikes were docked around ${clock(st.min)}, and ${plural(dry, 'station')} ${dry === 1 ? 'was' : 'were'} empty.` : `Nothing was recorded around ${clock(st.min)}. This day has counts from ${clock(dockLog.span(st.date)?.[0] ?? 0)} to ${clock(dockLog.span(st.date)?.[1] ?? 0)}.`}</p>
        ${out ? `<p>Around ${clock(st.min)}, ${num(out)} people were out riding.</p>` : ''}`)
      + (known ? `<h3>Filling up</h3><ul class="list">${net.filter(x => x[1] > least).slice(0, 5).map(row).join('')}</ul>
      <h3>Emptying out</h3><ul class="list">${net.filter(x => x[1] < -least).slice(-5).reverse().map(row).join('')}</ul>
      <p class="note">Bikes gained or lost per hour${st.date ? '' : ', on average, September to November 2026'}.</p>` : real ? '<p class="note">These are recorded counts. Rides for this month aren’t published yet, so no riders are shown.</p>' : '');
  }
  $('now').innerHTML = h; drawMine(); marks();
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
      return lead + `<h3>Closest to you</h3><ul class="list">${listed.map(([m, s], i) => `<li><button data-scoot="${i}"><b>${walkMin(m)} min walk</b><small>${num(m * 3.281)} feet away</small><em style="color:${level(s) === 'empty' ? COL.empty : LIME}">${miles(s).toFixed(miles(s) < 10 ? 1 : 0)} mi</em></button></li>`).join('')}</ul>` + note;
    }
    const n = H.map(h => [h, 0]); ok.forEach(s => { if (s.hood != null) n[s.hood][1]++; });
    return lead + `<h3>Where they are</h3><ul class="list">${n.sort((a, b) => b[1] - a[1]).slice(0, 10).map(([h, v]) => go('n=' + h.i, h.name, `${num(v / (ok.length || 1) * 100)}% of the city’s scooters`, num(v), OPC.Lime)).join('')}</ul>` + note;
  }
  const f = frame(recDay(), st.min), sp = scootLog.span(recDay()), when = st.date ? long(st.date) : `a ${DAYS[st.day]}`;
  if (!f && scootLog.recorded(recDay()) > scootLog.of(recDay()).length) return '<p class="lead">Loading the recorded counts…</p>';
  if (!f) return `<p class="lead">${sp ? `No scooter counts for ${clock(st.min)} on ${when}${st.date ? '' : ' yet'}.` : `No ${DAYS[st.day]} has been recorded yet.`}</p><p class="note">${sp ? `Recorded so far: ${clock(sp[0])} to ${clock(sp[1])}. ` : ''}Lime publishes only where scooters are now, so this day fills in as Last Bike Standing records it.</p>`;
  const net = H.map(h => [h, 0]); f.list.forEach(c => { if (c.hood != null && c.d) net[c.hood][1] += c.d; });
  net.sort((a, b) => b[1] - a[1]);
  const row = ([h, v]) => go('n=' + h.i, h.name, 'change in the past hour', (v > 0 ? '+' : '−') + num(Math.abs(v)), COL[v > 0 ? 'in' : 'out']);
  const up = net.filter(x => x[1] >= 1).slice(0, 5), down = net.filter(x => x[1] <= -1).slice(-5).reverse();
  return `<p class="lead">About ${num(f.total)} scooters were parked around ${clock(st.min)} on ${st.date ? when : f.days === 1 ? `the one ${DAYS[st.day]}` : `the ${f.days} ${DAYS[st.day]}s`}${st.date ? '' : ' recorded so far'}.</p>
    ${up.length ? `<h3>Filling up</h3><ul class="list">${up.map(row).join('')}</ul>` : ''}${down.length ? `<h3>Emptying out</h3><ul class="list">${down.map(row).join('')}</ul>` : ''}
    <p class="note">${f.change ? 'Changes come from rides and from Lime’s crews moving scooters.' : 'Rings showing gains and losses appear once a full hour has been recorded.'}</p>`;
}
function pickScooter(s) {
  st.scoot = s; st.hood = null; if (location.hash !== '#scooters') history.replaceState(null, '', '#scooters');
  hoodState(); card(); $('card').scrollTop = 0; paint();
  folded(() => map.easeTo({center: s.pos, zoom: Math.max(map.getZoom(), 16), pitch: tilt(60), offset: wide() ? [-160, 0] : [0, -(innerHeight - 292) * .2], duration: calm ? 0 : 800}));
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
  const past = docksAt(st.day, st.min).bikes(s.id);
  if (!st.live) return past.length >= 3 ? `<h3>Will there be a bike?</h3><p class="note" style="margin:0">On ${past.length} recorded ${DAYS[st.day]}s around ${clock(st.min)}, there were usually ${past.sort((a, b) => a - b)[past.length >> 1]} bikes. It was empty on ${past.filter(x => !x).length || 'none'} of them.</p>` : '';
  if (!v?.on || s.days[st.day] < 4) return '';
  const rows = [30, 60, 120, 180].map(m => [m, forecast(s, v, st.day, st.min, m)]), col = p => COL[p >= .8 ? 'ok' : p >= .5 ? 'low' : 'empty'];
  return `<h3>Will there be a bike?</h3><table class="odds"><thead><tr><th>If you arrive at</th><th>A bike</th><th>An open dock</th></tr></thead><tbody>${rows.map(([m, f]) => `<tr><td>${clock(Math.round((st.min + m) / 5) * 5)}</td><td style="color:${col(f.bike)}">${pc(f.bike)}</td><td style="color:${col(f.dock)}">${pc(f.dock)}</td></tr>`).join('')}</tbody></table>
    <p class="note">Estimated from the bikes there now and how riders usually use this station. Restocking vans can change it.</p>`;
}
function stationCard(s) {
  const v = live?.get(s.uuid);
  const near = S.filter(x => x !== s && live?.get(x.uuid)?.on && live.get(x.uuid).b > 1).sort((a, b) => metres(s.pos, a.pos) - metres(s.pos, b.pos))[0];
  const o = usual(s, 0), i = usual(s, 1), then = !st.live && st.date ? docksOn(st.date, st.min)?.[s.id] : null, df = flows();
  return `<h2>${esc(s.name)}</h2><p class="sub">${esc(H[s.hood].name)}${s.kind === 'new' ? ', new station' : ''}</p>
    ${!st.live ? then ? `<div class="counts"><div><b>${then[0]}</b>bikes at ${clock(Math.floor(st.min / 5) * 5)}</div><div><b>${then[1]}</b>open docks</div></div>` : '' : v ? `<div class="counts"><div><b>${v.b}</b>bikes now</div><div><b>${v.e}</b>electric</div><div><b>${v.d}</b>open docks</div></div>` : ''}
    ${!st.live ? '' : v && !v.on ? '<p class="verdict">Not renting right now.</p>' : v && !v.b && near ? `<p class="verdict">Empty. ${esc(near.name)} has ${live.get(near.uuid).b}, ${walkMin(metres(s.pos, near.pos))} min away on foot.</p>` : ''}
    ${outlook(s, v)}
    ${st.live ? `<p class="note">${lastBike(s, v)}</p>` : ''}
    ${s.days[st.day] ? `<h3>A typical ${DAYS[st.day]}</h3><div class="keys"><span><i style="background:var(--out)"></i>Leaving</span><span><i style="background:var(--in)"></i>Arriving</span></div>${dayCurve(s.f[st.day], st.min)}
    <p class="note">Around ${clock(st.min)}: ${o.toFixed(1)} leave and ${i.toFixed(1)} arrive per hour.${df ? ` That day it was ${num(at(df[s.i][0], st.min))} and ${num(at(df[s.i][1], st.min))}.` : ''}</p>` : ''}
    ${s.to.length ? `<h3>Where people ride from here</h3><ul class="list">${s.to.slice(0, 5).map(([j, c, m]) => go('s=' + S[j].id, S[j].name, `usually ${m} min`, num(c), COL.ok)).join('')}</ul>` : ''}
    <div class="acts"><button class="primary" data-mine>${mine?.id === s.id ? 'Remove as my station' : 'Make this my station'}</button></div>
    <div class="acts"><a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${s.lat},${s.lon}">Directions</a><button data-share>Copy link</button></div>`;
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
  c.innerHTML = '<button class="x" aria-label="Close">×</button>' + (sc ? scootCard(sc) : s ? stationCard(s) : scootMode() ? scootHoodCard(h) : hoodCard(h));
  c.scrollTop = y;
}
$('card').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.matches('.x')) home();
  else if (t.dataset.go) location.hash = t.dataset.go;
  else if ('mine' in t.dataset) { const s = S[st.sel]; if (mine?.id === s.id) setMine(null); else { setMine(s); home(); } }
  else if ('from' in t.dataset) { const h = H[st.hood]; setEnd('tf', h.name, h.c); location.hash = 'trip'; $('rail').classList.add('open'); $('tt').focus(); }
  else if ('share' in t.dataset) { try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast('Copy the address from your browser bar'); } }
});
let toastT;
function toast(m, ms = 3500) { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, ms); }

// On phones the panel folds away first, which changes the map's height; move the map once that has finished.
function folded(move) {
  const r = $('rail'), open = !wide() && r.classList.contains('open');
  if (!wide()) r.classList.remove('open');
  if (open) setTimeout(move, 350); else move();
}
function fit(pts, z = 15.5) {
  const b = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
  const move = () => { const c = map.cameraForBounds(b, {padding: wide() ? {top: 110, bottom: 90, left: 70, right: $('card').hidden ? 80 : 390} : {top: 80, bottom: 40, left: 40, right: 60}, maxZoom: z, bearing: map.getBearing()}); map.easeTo({center: c.center, zoom: c.zoom - .15, pitch: tilt(55), duration: calm ? 0 : 1300}); };
  if (wide()) move(); else setTimeout(move, 350);   // the panel changes the map's height first
}

// ---------- links: #s=station  #n=neighborhood  #r=from,to  #city  #about ----------
function hoodState() { if (ready) H.forEach(h => map.setFeatureState({source: 'hoods', id: h.i}, {on: st.hood === h.i})); }
function route() {
  const h = decodeURIComponent(location.hash.slice(1)), sheet = $('sheet'), was = !sheet.hidden;
  const telling = /^story(=|$)/.test(h); if (st.telling && !telling) { story.end(); if (bikeMode()) { setLive(); if (!h && ready) whole(); } }
  const page = {city: cityPage, about: aboutPage}[h];
  sheet.hidden = !page;
  $('app').inert = !sheet.hidden;
  document.title = ({scooters: 'Scooters | Last Bike Standing', trip: 'Get me there | Last Bike Standing', city: 'The city in numbers | Last Bike Standing', about: 'About | Last Bike Standing'})[h] || 'Last Bike Standing';
  if (!sheet.hidden) { stop(); page(sheet, city, S); sheet.scrollTop = 0; sheet.querySelector('a').focus({preventScroll: true}); return; }
  if (was) sheet.replaceChildren();
  const [k, v = ''] = h.split('=');
  if (telling) { if (!ready) return; st.sel = st.hood = st.scoot = null; hoodState(); card(); setLines([]); setArcs([]); $('rail').classList.remove('open'); return story.start(v); }
  const m = {scooters: 'scoot', trip: 'trip', events: 'bike', '': 'bike'}[h] || (k === 'r' || k === 'e' || ((k === 's' || k === 'n') && st.mode === 'trip') || (k === 's' && scootMode()) ? 'bike' : null);
  if (m) setMode(m);
  if (h && h !== 'scooters') st.scoot = null;
  st.sel = k === 's' ? byId.get(v) ?? null : null;
  st.hood = k === 'n' && H[+v] ? +v : null;
  hoodState(); card(); $('card').scrollTop = 0;
  if (!ready) return;
  if (st.sel != null) {
    const s = S[st.sel], max = s.to[0]?.[1] || 1;
    document.title = `${s.name} | Last Bike Standing`;
    setArcs(s.to.slice(0, 5).map(([j, c]) => line(s.pos, S[j].pos, COL.ok, 1 + c / max * 3.5)));
    if (st.reports) toggleReports(false);
    folded(() => map.easeTo({center: s.pos, zoom: Math.max(map.getZoom(), 14.4), pitch: tilt(60), offset: wide() ? [-160, 0] : [0, -(innerHeight - 292) * .2], duration: calm ? 0 : 900}));
  } else if (st.hood != null) {
    const x = H[st.hood], to = city.hoodroutes.filter(r => r[0] === x.i && r[1] !== x.i).slice(0, 5);
    document.title = `${x.name} | Last Bike Standing`;
    folded(() => map.easeTo({center: x.c, zoom: 13.8, pitch: tilt(60), offset: wide() ? [-160, 0] : [0, -(innerHeight - 292) * .2], duration: calm ? 0 : 900}));
    setArcs(st.reports || !bikeMode() ? [] : to.map(r => line(x.c, H[r[1]].c, COL.ok, 1 + r[2] / to[0][2] * 4)));
  } else if (k === 'r') {
    const [a, b] = v.split(',').map(x => S[byId.get(x)]);
    if (a && b) { setArcs([line(a.pos, b.pos, '#edf3f0', 4)]); fit([a.pos, b.pos]); toast(`${a.name} to ${b.name}`); }
  } else if (!st.trip) { setLines([]); setArcs([]); }
  paint();
}
addEventListener('hashchange', route);
addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && e.target !== $('q')) st.telling ? leaveStory() : home(); });

// ---------- time ribbon: the slider is the day's ride volume ----------
const DOW = d => d === 0 ? [0, 1, 2, 3, 4] : [d === 1 ? 5 : 6];
function skyline() {
  const c = $('skyline'), W = c.clientWidth, Hh = c.clientHeight, r = devicePixelRatio || 1;
  c.width = W * r; c.height = Hh * r;
  const g = c.getContext('2d'); g.scale(r, r);
  const w = DOW(st.day), mine = bikeMode() && got(st.date), prof = mine ? mine.starts.map(v => v * 4) : Array.from({length: 24}, (_, h) => w.reduce((n, d) => n + city.hourdow[d][h], 0) / w.length), max = Math.max(...city.hourdow.flat());
  const base = Hh - 16, n = Math.floor(W / 5), x0 = st.min / 1440 * W;
  for (let i = 0; i < n; i++) {
    const t = (i + .5) / n * 1440, sc = scootMode() ? total(recDay(), t) : 0;
    const h = scootMode() ? (sc ? Math.min(1, sc / 3500) * (base - 3) : 1) : Math.max(1.5, Math.min(1, (mine ? prof[Math.floor(t / 15)] : at(prof, t)) / max) * (base - 3));
    g.fillStyle = i * W / n < x0 ? (scootMode() ? LIME : '#ff8a4c') : '#2f5559';
    g.fillRect(i * W / n, base - h, W / n - 1.5, h);
  }
  g.fillStyle = '#9db4b3'; g.font = '12px "Schibsted Grotesk", sans-serif'; g.textAlign = 'center';
  for (const h of [3, 6, 9, 12, 15, 18, 21]) if (W > 420 || h % 6 === 0) g.fillText(clock(h * 60), h / 24 * W, Hh - 2);
  g.fillStyle = '#edf3f0'; g.fillRect(x0 - 1, 0, 2, base);
}
function ribbon() {
  $('time').textContent = clock(st.live ? st.min : Math.floor(st.min / 5) * 5);
  document.querySelectorAll('#days [data-d]').forEach(b => { b.disabled = scootMode() && b.dataset.d !== 'live' && !scootLog.recorded(+b.dataset.d); b.title = b.disabled ? 'Not recorded yet' : ''; });
  $('day').textContent = st.live ? ((scootMode() ? scootFail : liveFail) ? 'Feed offline' : 'Live') : st.date ? new Date(st.date + 'T12:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'}) : ['Weekday', 'Saturday', 'Sunday'][st.day];
  $('slider').value = st.min; $('slider').setAttribute('aria-valuetext', `${clock(st.min)}, ${st.live ? 'live' : DAYS[st.day]}`);
  $('pick').setAttribute('aria-pressed', !!st.date); $('pickname').textContent = st.date ? new Date(st.date + 'T12:00').toLocaleDateString('en-US', {month: 'short', day: 'numeric'}) : 'Pick a day';
  document.querySelectorAll('#days [data-d]').forEach(b => b.setAttribute('aria-pressed', !st.date && b.dataset.d === (st.live ? 'live' : String(st.day))));
  skyline();
}
function setTime(min, day = st.day) { st.live = false; st.need = {}; marks(); st.min = min; st.day = day; if (st.reports) toggleReports(false); if (scootMode()) st.scoot = null; else loadDay(); refresh(); recall(); }
function setLive() { stop(); st.date = null; if (st.reports) toggleReports(false); st.live = true; Object.assign(st, sfNow()); refresh(); }
function refresh() { ribbon(); panel(); legend(); card(); paint(); }
$('slider').oninput = e => { st.scoot = null; const p = st.playing; setTime(+e.target.value); st.playing = p; };
$('days').onclick = e => { const d = e.target.dataset.d; if (e.target.closest('#pick')) return $('cal').hidden ? openCal(true) : closeCal(); if (!d) return; closeCal(); st.date = null; if (d === 'live') setLive(); else setTime(st.min, +d); };
new ResizeObserver(() => { map.resize(); skyline(); }).observe($('stage'));

// ---------- riders ----------
const dow = d => { const w = new Date(d + 'T12:00').getDay(); return w === 6 ? 1 : w === 0 ? 2 : 0; }, published = d => city.daily.some(x => x[0] === d);
function loadDay() {
  const d = rideDay(); if (!published(d) || got(d)) return Promise.resolve(got(d));
  return loadRides(d, S).then(x => { if (rideDay() === d && !st.live) refresh(); return x; }).catch(() => { toast('Rides for this day could not load'); return null; });
}
// ---------- the calendar ----------
function calDays() {
  const m = new Map();
  if (scootMode()) for (const d of scootLog.dates()) { const [a, b] = scootLog.span(d), whole = b - a > 1200; m.set(d, {v: whole ? 1 : .35, part: !whole, text: `Recorded ${clock(a)} to ${clock(b)}.`}); }
  else {
    const top = Math.max(...city.daily.map(x => x[1]));
    for (const x of city.daily) m.set(x[0], {v: x[1] / top, text: `${num(x[1])} rides.`});
    for (const d of dockLog.dates()) if (!m.has(d)) m.set(d, {v: .3, part: true, text: `Dock counts recorded ${clock(dockLog.span(d)[0])} to ${clock(dockLog.span(d)[1])}.`});
  }
  return m;
}
function openCal(focus) {
  $('cal').hidden = false; $('pick').setAttribute('aria-expanded', true);
  drawCalendar($('cal'), {fresh: focus, days: calDays(), picked: st.date, color: scootMode() ? LIME : COL.out, close: () => { closeCal(); $('pick').focus(); }, pick: d => { closeCal(); pickDay(d); },
    note: scootMode() ? 'Pick a day Last Bike Standing has recorded.' : 'Pick any day to replay it.',
    title: scootMode() ? 'Lime doesn’t publish where scooters were, so only days we recorded are here.' : 'Darker means fewer rides. December rides come out in early January.'});
  if (focus) $('cal').querySelector('[aria-pressed=true], [data-date]:not(:disabled)')?.focus();
}
function closeCal() { $('cal').hidden = true; $('pick').setAttribute('aria-expanded', false); }
document.addEventListener('pointerdown', e => { if (!$('cal').hidden && !e.target.closest('#cal, #pick')) closeCal(); });
function pickDay(d) {
  stop(); st.date = d; let min = st.min; const sp = scootMode() ? scootLog.span(d) : published(d) ? null : dockLog.span(d);
  if (sp) min = Math.max(sp[0], Math.min(sp[1], min)); else if (st.live) min = 480;
  if (st.hood != null || st.sel != null) card();
  setTime(min, dow(d)); $('rail').scrollTop = 0;
}
let riding = null;
function riders() {
  const d = rideDay(), show = !st.live && !st.reports && bikeMode() && !!got(d), key = show ? d : null;
  if (key !== riding) {
    riding = key;
    scene.rides(show ? got(d).rides.filter(x => x.a !== NONE && x.b !== NONE).map(x => ({t: x.t, d: x.d, a: S[x.a].pos, b: S[x.b].pos, c: x.e ? '#ffd9a0' : '#edf3f0', o: .95, w: 2.1})) : null);
  }
  if (scene.time !== st.min) { scene.time = st.min; if (show) map.triggerRepaint(); }
}
let last = 0, slow = 0;
function tick(now) {
  if (st.playing) {
    st.min = (st.min + Math.min(100, now - last) / 1000 * 20) % 1440;   // a day in 72 seconds
    const sp = scootMode() ? scootLog.span(recDay()) : st.date && !published(st.date) ? dockLog.span(st.date) : null;
    if (sp && (st.min > sp[1] || st.min < sp[0])) st.min = sp[0];
    ribbon();
    if (now - lastPaint > 220) paint();
    if (now - slow > 900) { slow = now; panel(); card(); }
  }
  if (st.telling) story.tick(now - last);
  last = now; riders(); requestAnimationFrame(tick);
}
const ICON = {play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z'};
function stop() { if (st.playing) { st.playing = false; refresh(); } $('play').querySelector('path').setAttribute('d', ICON.play); $('play').setAttribute('aria-label', 'Play the day'); }
$('play').onclick = () => {
  if (st.playing) return stop();
  if (scootMode() || (st.date && !published(st.date))) {
    const sp = log().span(recDay());
    if (!sp || sp[1] - sp[0] < 30) return toast(sp ? 'Only a few minutes are recorded so far. Try again in an hour or so.' : `No ${DAYS[st.day]} has been recorded yet`);
    if (st.live || st.min >= sp[1] || st.min < sp[0]) setTime(sp[0], st.day);
  } else if (st.live) setTime(5 * 60, st.day); else loadDay();
  st.playing = true; $('play').querySelector('path').setAttribute('d', ICON.pause); $('play').setAttribute('aria-label', 'Pause');
};

// ---------- filters, legend ----------
const atLeast = k => `${st.need[k]}+ ${NEEDS[k][0]}${st.need[k] === 1 ? '' : 's'}`;
const drawFilters = () => $('filters').innerHTML = st.mode === 'trip' ? '' : !scootMode() ? Object.entries(NEEDS).map(([k, v]) => `<label class="need" data-k="${k}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${v[1]}"/></svg><span></span><svg class="down" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg><select aria-label="At least how many ${v[0]}s"><option value="0">Any number of ${v[0]}s</option>${AMOUNTS.map(n => `<option value="${n}">${n} or more</option>`).join('')}</select></label>`).join('') + '<button id="clear" hidden></button>'
  : [5, 10, 15].map(m => `<button data-mi="${m}" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h15v8H3zM21 11v2M6 11v2M9 11v2M12 11v2"/></svg>${m}+ miles left</button>`).join('') + '<span class="sep"></span><button id="rep" aria-pressed="false" title="Complaints and citations for Lime, Spin and Lyft"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h3l3 12M11 18a2.5 2.5 0 1 0 0-.1M17 12v3M11 16h6M4 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0"/></svg>Reports by neighborhood</button>';
drawFilters();
$('filters').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'clear') st.need = {};
  else if (b.id === 'rep') { toggleReports(!st.reports); if (st.reports) { stop(); if (st.sel != null || st.scoot) home(); } }
  else if (b.dataset.mi) { if (st.reports) toggleReports(false); st.minMiles = st.minMiles === +b.dataset.mi ? 0 : +b.dataset.mi; if (!st.live) setLive(); }
  marks(); refresh();
};
$('filters').onchange = e => { st.need[e.target.parentNode.dataset.k] = +e.target.value; if (!st.live) setLive(); else refresh(); };
function marks() {
  document.querySelectorAll('.need').forEach(l => {
    const k = l.dataset.k, n = st.need[k], name = NEEDS[k][0] + 's', sel = l.querySelector('select');
    l.classList.toggle('on', !!n); l.querySelector('span').textContent = n ? atLeast(k) : name[0].toUpperCase() + name.slice(1);
    if (+sel.value !== (n || 0)) sel.value = n || 0;
  });
  const c = $('clear'); if (c) { c.hidden = !needs().length; c.textContent = `Clear${live ? ` (${S.filter(meets).length} match)` : ''}`; }
  document.querySelectorAll('#filters button[aria-pressed]').forEach(b => b.setAttribute('aria-pressed', b.id === 'rep' ? st.reports : st.minMiles === +b.dataset.mi));
}
function toggleReports(on) { st.reports = on; if (on) { st.need = {}; setLines([]); whole(); } marks(); }
let legendKey = '';
function legend() {
  const key = st.reports ? `r${st.op}${st.what}` : st.mode + (st.live ? 'l' : 't') + counted();
  if (key === legendKey) return;
  legendKey = key;
  const i = (c, t, x = '') => `<span><i class="${x}" style="background:${c}"></i>${t}</span>`;
  const sel = (id, o, v) => `<select id="${id}" aria-label="${id === 'lo' ? 'Company' : 'Report type'}">${o.map(x => `<option${x === v ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
  $('legend').innerHTML = st.reports ? `<span>${sel('lo', ['Lime', 'Spin', 'Lyft'], st.op)} ${sel('lw', ['complaints', 'citations'], st.what)}</span>${i('#12302f', 'Few')}${i(OPC[st.op], 'Many')}`
    : scootMode() && st.live ? i(LIME, 'Scooter') + i(COL.empty, 'Under 3 miles left') + '<span class="dim">Brighter means more scooters</span>'
    : scootMode() ? i(COL.in, 'Gained in the past hour') + i(COL.out, 'Lost') + '<span class="dim">Brighter means more scooters</span>'
    : counted() ? i(COL.empty, 'Empty') + i(COL.low, '1 to 3 bikes') + i(COL.ok, '4 or more') + i(COL.full, 'No open docks') + '<span class="dim">Taller means more bikes</span>'
    : i(COL.in, 'Gaining bikes') + i(COL.even, 'Even') + i(COL.out, 'Losing bikes') + '<span class="dim">Taller means busier</span>';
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
suggest($('q'), $('hits'), x => !scootMode() || x.go[0] === 'n', async x => {
  $('q').blur();
  if (x.go) { $('q').value = ''; location.hash = x.go; return; }
  try { const p = await geocode(x.addr); if (p) setPin(p); else toast('No San Francisco address matched that'); }
  catch { toast('Address search isn’t answering. Try a station or neighborhood.'); }
});

// ---------- my station and commute ----------
let mine = recallMine(), flags = [], picking = null, back = null, drawn = '', said = null, installer = null;
if (!byId.has(mine?.id)) mine = null;   // {id, walk, to, toWalk, watch}: the station by home, the one by work, and an alert that's on
if (mine && !byId.has(mine.to)) delete mine.to;
const station = id => S[byId.get(id)], V = s => live?.get(s.uuid);
const flyMine = () => map.easeTo({center: station(mine.id).pos, zoom: 14.6, pitch: 60, duration: calm ? 0 : 1400});
function flag() {   // names your stations on the bike map
  flags.forEach(f => f.remove()); flags = []; if (!mine || !ready || !bikeMode()) return;
  for (const [id, name] of [[mine.id, mine.to ? 'Home' : 'My station'], [mine.to, 'Work']]) if (id) {
    const el = document.createElement('div'); el.className = 'flag'; el.textContent = name;
    flags.push(new maplibregl.Marker({element: el, anchor: 'top', offset: [0, 8]}).setLngLat(station(id).pos).addTo(map));
  }
}
function setMine(s, walk = 5) {   // the home station; null forgets everything
  const same = mine?.to && s && mine.to !== s.id ? {to: mine.to, toWalk: mine.toWalk} : {};
  mine = s ? {id: s.id, walk: Math.min(30, walk), ...same} : null; picking = said = back = null; saveMine(mine); flag(); drawMine(); card();
  if (s) { $('rail').scrollTop = 0; $('rail').classList.add('open'); setTimeout(flyMine, wide() ? 0 : 350); }
}
function setWork(s, walk = 5) {
  if (s?.id === mine.id) return toast('That’s your home station. Pick a different one.');
  if (s) Object.assign(mine, {to: s.id, toWalk: Math.min(30, walk)}); else { delete mine.to; delete mine.toWalk; }
  delete mine.watch; picking = said = back = null; saveMine(mine); flag(); drawMine();
  if (s) fit([station(mine.id).pos, s.pos]);
}
// Which way you're going: to work from the evening until noon, home in between, unless you say otherwise.
const homeward = () => !!mine.to && (back ?? (sfNow().min >= 720 && sfNow().min < 1200));
const nearby = (s, ok) => live && S.filter(x => x !== s && V(x)?.on && ok(V(x))).sort((p, q) => metres(s.pos, p.pos) - metres(s.pos, q.pos))[0];
function leg(home) {
  const a = station(home ? mine.to : mine.id), b = mine.to ? station(home ? mine.id : mine.to) : null, walk = home ? mine.toWalk : mine.walk, now = sfNow(), v = V(a), vb = b && V(b);
  const ans = answer(a, v, now, walk), end = b && arrival(b, vb, now, walk + rideMin(a, b, b.i));
  return {a, b, v, vb, walk, ans, end, bikes: ans.other && nearby(a, x => x.b > 2), docks: vb && end.p < .6 && nearby(b, x => x.d > 4)};
}
const phone = matchMedia('(pointer:coarse)').matches, apple = /iPhone|iPad|iPod/.test(navigator.userAgent), installed = matchMedia('(display-mode:standalone)').matches || navigator.standalone;
const watching = () => mine?.watch && mine.watch.until > Date.now();
function drawMine() {
  const show = bikeMode() && st.live; $('mine').hidden = !show; if (!show) return;
  const pick = !mine || picking, work = picking === 'to';
  $('minepick').hidden = !pick; $('mineout').hidden = !!pick;
  if (pick) {
    $('picktitle').textContent = work ? 'Where do you ride to?' : 'When should you leave?';
    $('picktext').textContent = work ? 'Pick the station by work or school to see if there’ll be an open dock when you arrive.' : 'Pick your station to see when its bikes usually run out.';
    $('mineme').hidden = work; $('minecancel').hidden = !mine; $('minedrop').hidden = !(work && mine.to); return;
  }
  if (document.activeElement?.id === 'walk') return;
  const home = homeward(), {a, b, v, walk, ans, end, bikes, docks} = leg(home), next = home || dayOff() ? '' : morning(a, v, sfNow(), new Date(sfDay() + 'T12:00').getDay(), walk), w = watching();
  const alt = (s, sub, n, what) => `<ul class="list">${go('s=' + s.id, s.name, sub, plural(n, what), COL.ok)}</ul>`;
  const html = `${b ? `<div class="tabs"><button type="button" data-way="0" aria-pressed="${!home}">To work</button><button type="button" data-way="1" aria-pressed="${home}">Back home</button></div>` : ''}
    <h2>${ans.title}</h2><p>${v?.on && v.b && ans.title !== 'Leave now' ? `${plural(v.b, 'bike')} now, ${v.e} electric. ` : ''}${ans.text}</p>
    ${bikes ? alt(bikes, `${walkMin(metres(a.pos, bikes.pos))} min walk from there`, V(bikes).b, 'bike') : ''}${next ? `<p>${next}</p>` : ''}
    ${end?.text ? `<p>${esc(end.text)}</p>` : ''}${docks ? alt(docks, `${walkMin(metres(b.pos, docks.pos))} min walk from there`, V(docks).d, 'open dock') : ''}
    ${said ? `<p class="said"><b>${esc(said.at)}</b> ${esc(said.text)}</p>` : ''}
    ${w ? `<p class="watch">Watching ${esc(station(mine.watch.home ? mine.to : mine.id).name)}${b ? ' and your docks' : ''} until ${clock(Math.round((sfNow().min + (mine.watch.until - Date.now()) / 60000) / 5) * 5)}. ${phone ? 'Keep Last Bike Standing open with your screen on.' : 'Keep this tab open.'} <button class="link" type="button" data-unwatch>Stop</button></p>` : '<button class="primary" type="button" data-watch>Alert me when it’s time to leave</button>'}
    <p class="note"><a href="#s=${a.id}">${esc(a.name)}</a>, <select id="walk" aria-label="Minutes to walk to this station">${Array.from({length: 30}, (_, i) => `<option value="${i + 1}"${i + 1 === walk ? ' selected' : ''}>${i + 1} min</option>`).join('')}</select> walk. <button class="link" type="button" data-pick="${home ? 'to' : 'id'}">Change</button></p>
    <p class="note">${b ? `<a href="#s=${b.id}">${esc(b.name)}</a>, about ${rideMin(a, b, b.i)} min ride. <button class="link" type="button" data-pick="${home ? 'id' : 'to'}">Change</button>` : '<button class="link" type="button" data-pick="to">Add your work station</button>'}</p>
    ${!installed && (installer || apple) ? '<p class="note"><button class="link" type="button" data-install>Add Last Bike Standing to your home screen</button></p>' : ''}`;
  if (html !== drawn || !$('mineout').firstChild) $('mineout').innerHTML = drawn = html;
}
// The morning estimate is for working days, so it's left out before (or early on) the fixed holidays.
const dayOff = () => { const d = new Date(sfDay() + 'T12:00'); if (sfNow().min >= 300) d.setDate(d.getDate() + 1); return ['1-1', '7-4', '12-25'].includes(`${d.getMonth() + 1}-${d.getDate()}`); };
const stamp = () => clock(sfNow().min);
async function startWatch() {
  const home = homeward(), l = leg(home); if (!l.v) return toast('Still waiting for the live count. Try again in a moment.');
  mine.watch = {until: Date.now() + 4 * 3600e3, home, was: status(l.ans, l.v, l.end, l.vb)}; said = null; saveMine(mine); drawMine();
  const out = await allow();
  toast(!out ? (apple && !installed ? 'On iPhone, add Last Bike Standing to your home screen to get notifications. Until then, alerts show on this page.' : 'Notifications are off for this site, so alerts will only show on this page.') : l.ans.level === 2 ? 'We’ll tell you when bikes are back' : l.ans.level === 1 ? 'It’s already time to leave. We’ll tell you if the bikes run out.' : 'We’ll tell you when it’s time to leave', 7000);
}
function tell(title, body) { said = {at: stamp(), text: `${title}. ${body}`}; notify(title, body); toast(title, 9000); }
function checkWatch() {   // after every live count
  if (!mine?.watch) return;
  if (!watching()) { delete mine.watch; saveMine(mine); return drawMine(); }
  const w = mine.watch;
  if (liveFail) { if (!w.lost && Date.now() / 1000 - liveAt > 600) { w.lost = true; saveMine(mine); tell('Last Bike Standing lost the live bike count', 'It will keep trying. Check the Bay Wheels app before you leave.'); drawMine(); } return; }
  w.lost = false;
  const l = leg(w.home), near = (s, from, n, what) => s ? `${s.name} has ${plural(n, what)}, ${walkMin(metres(from.pos, s.pos))} min walk from there.` : '';
  if (!l.v) return;
  const [say, was] = news(w.was, status(l.ans, l.v, l.end, l.vb), {...l, otherBikes: near(l.bikes, l.a, l.bikes && V(l.bikes).b, 'bike'), otherDocks: near(l.docks, l.b, l.docks && V(l.docks).d, 'open dock')});
  w.was = was; saveMine(mine);
  if (say.length) { say.forEach(x => tell(...x)); said.text = say.map(x => x.join('. ')).join(' '); drawMine(); }
}
const sfDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles'}).format(new Date());
const closest = p => S.filter(s => !live || V(s)?.on).sort((a, b) => metres(p, a.pos) - metres(p, b.pos))[0];
const choose = (s, walk) => picking === 'to' ? setWork(s, walk) : setMine(s, walk);
const nearMine = p => { const s = closest(p); choose(s, walkMin(metres(p, s.pos))); };
function pickStation() { $('rail').classList.add('open'); $('rail').scrollTop = 0; $('mq').focus(); }
$('mineout').onclick = async e => {
  const b = e.target.closest('button'), d = b?.dataset; if (!b) return;
  if (d.go) location.hash = d.go;
  else if (d.way) { back = d.way === '1'; drawMine(); $('mineout').querySelector(`[data-way="${d.way}"]`).focus(); }
  else if (d.pick) { picking = d.pick; drawMine(); pickStation(); }
  else if ('watch' in d) startWatch();
  else if ('unwatch' in d) { delete mine.watch; said = null; saveMine(mine); drawMine(); }
  else if ('install' in d) { if (installer) { installer.prompt(); installer = null; drawMine(); } else toast('Tap the Share button, then “Add to Home Screen”', 7000); }
};
$('mineout').onchange = e => { mine[homeward() ? 'toWalk' : 'walk'] = +e.target.value; e.target.blur(); saveMine(mine); drawMine(); };
$('minecancel').onclick = () => { picking = null; drawMine(); };
$('minedrop').onclick = () => setWork(null);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; drawMine(); });
suggest($('mq'), $('mql'), x => x.go[0] === 's', async x => {
  $('mq').value = ''; $('mq').blur();
  if (x.go) return choose(station(x.go.slice(2)));
  try { const p = await geocode(x.addr); if (p) nearMine(p); else toast('No San Francisco address matched that'); } catch { toast('Address search isn’t answering. Try a station name.'); }
});
$('mineme').onclick = () => locate(nearMine);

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
  map.easeTo({center: p, zoom: 15, pitch: tilt(60), duration: calm ? 0 : 1000}); $('rail').classList.add('open');
}
const locate = then => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => {
  const c = [p.coords.longitude, p.coords.latitude];
  if (c[0] < SF[0][0] || c[0] > SF[1][0] || c[1] < SF[0][1] || c[1] > SF[1][1]) toast('You’re outside San Francisco, so there’s nothing nearby to show'); else then(c);
}, () => toast('Couldn’t get your location. Search an address instead.')) : toast('This browser can’t share a location');
$('nearme').onclick = () => locate(setPin);
$('logo').onclick = whole;
// ---------- bikes or scooters ----------
function setMode(m) {
  if (st.mode === m) return;
  const was = st.mode; stop();
  Object.assign(st, {mode: m, live: true, sel: null, scoot: null, date: null, need: {}, minMiles: 0, reports: false}, sfNow());
  clearTrip(); $('trip').hidden = m !== 'trip'; $('find').hidden = !scootMode(); $('now').hidden = m === 'trip';
  $('app').classList.toggle('tripmode', m === 'trip'); $('rail').classList.remove('open'); $('rail').scrollTop = 0;
  hint();
  document.querySelectorAll('#mode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m));
  flag(); closeCal(); setLines([]); setArcs([]); drawFilters(); refresh(); poll();
  const dive = m === 'scoot' || was === 'scoot'; flat(m === 'scoot');
  if (ready && dive && !(st.telling && m !== 'scoot')) whole();
}
$('mode').onclick = e => { const m = e.target.dataset.m; if (!m || m === st.mode) return; setMode(m); home(); };
$('tfme').onclick = () => navigator.geolocation?.getCurrentPosition(p => { setEnd('tf', 'My location', [p.coords.longitude, p.coords.latitude]); $('tt').focus(); }, () => toast('Couldn’t get your location. Type an address instead.'));
$('findme').onclick = () => $('nearme').click();
function hint() { $('q').placeholder = scootMode() ? 'Neighborhood or address' : innerWidth < 1000 ? 'Station or address' : 'Station, neighborhood or address'; }
hint(); addEventListener('resize', hint);
$('grab').onclick = () => $('rail').classList.toggle('open');

const leaveStory = () => { history.replaceState(null, '', location.pathname + location.search); route(); };
const story = makeStory({S, city, map, st, wide, calm, setMode, paint, toast, now: sfNow, view: VIEW, scooters: () => scoots?.length, pickStation,
  home: leaveStory});
refresh(); requestAnimationFrame(tick);
poll(); setInterval(() => { if (!document.hidden || watching()) poll(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() / 1000 - (scootMode() ? scootAt : liveAt) > 70) poll(); });
