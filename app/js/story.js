// The opening story: seven scenes on the real map, about a minute long. Bike scenes replay real days (app/data/days).
//   #story plays it, #story=storm starts at one scene
import {$, esc, num, clock} from './util.js';
import {got, loadRides, NONE} from './days.js';

const WED = '2026-10-14', SAT = '2026-10-17', STORM = '2026-11-18', DOWNTOWN = 'Financial District/South Beach';
const SEEN = 'fogline.story';
export const seenStory = () => { try { return !!localStorage.getItem(SEEN); } catch { return true; } };

// app: {S, city, map, st, wide, calm, setMode, paint, scooters(), home(), pickStation()}
export function makeStory(app) {
  const {S, city, map, st} = app, H = city.hoods, box = $('story');
  const long = d => new Date(d + 'T12:00').toLocaleDateString('en-US', {weekday: 'long', month: 'long', day: 'numeric'});
  const out = (d, m) => got(d)?.rides.filter(x => x.t <= m && x.t + x.d >= m).length ?? 0;
  // bikes a neighborhood gained between two times
  const net = (d, name, a, b) => { const h = H.findIndex(x => x.name === name), here = i => i !== NONE && S[i].hood === h; return got(d).rides.reduce((n, x) => n + (here(x.b) && x.t + x.d >= a && x.t + x.d < b) - (here(x.a) && x.t >= a && x.t < b), 0); };
  const busiest = d => { const n = new Float64Array(S.length); for (const x of got(d).rides) { if (x.a !== NONE) n[x.a]++; if (x.b !== NONE) n[x.b]++; } return S[n.indexOf(Math.max(...n))]; };
  const total = d => city.daily.find(x => x[0] === d)[1];
  const usual = d => { const w = new Date(d + 'T12:00').getDay(), l = city.daily.filter(x => x[0] !== d && !city.holidays.includes(x[0]) && new Date(x[0] + 'T12:00').getDay() === w).map(x => x[1]).sort((a, b) => a - b); return l[l.length >> 1]; };
  const cam = (lon, lat, zoom, pitch, bearing) => ({center: [lon, lat], zoom: app.wide() ? zoom : zoom - .9, pitch, bearing});
  const SCENES = [
    {id: 'dawn', date: WED, from: 285, to: 390, secs: 7, cam: () => cam(-122.425, 37.774, 12.6, 58, 10), title: 'San Francisco, before sunrise',
      text: () => `${long(WED)}, 2026. Each moving light is a real bike ride, drawn from dock to dock.`},
    {id: 'rush', date: WED, from: 420, to: 600, secs: 12, cam: () => cam(-122.4, 37.7855, 13.7, 66, 42), title: 'Then downtown fills up',
      text: () => `By 10 am, the Financial District has gained ${num(net(WED, DOWNTOWN, 420, 600))} bikes. Blue stations are filling. Orange ones are emptying.`},
    {id: 'home', date: WED, from: 960, to: 1140, secs: 12, cam: () => cam(-122.413, 37.778, 13.2, 64, 74), title: 'And in the evening, it lets go',
      text: () => `Between 4 and 7 pm, ${num(-net(WED, DOWNTOWN, 960, 1140))} more bikes leave the Financial District than arrive.`},
    {id: 'park', date: SAT, from: 660, to: 960, secs: 11, cam: () => cam(-122.464, 37.7705, 13.6, 62, 20), title: 'On Saturday, everyone goes to the park',
      text: () => `Midweek, the busiest station is ${busiest(WED).name}. On ${long(SAT)}, it’s ${busiest(SAT).name}.`},
    {id: 'storm', date: STORM, from: 960, to: 1140, secs: 11, cam: () => cam(-122.413, 37.778, 13.2, 64, 74), title: 'Then it pours',
      text: () => `${long(STORM)} brought ${(city.daily.find(x => x[0] === STORM)[2] / 25.4).toFixed(0)} inches of rain. It’s the same evening rush, with ${Math.round((1 - total(STORM) / usual(STORM)) * 100)}% fewer rides that day than a typical Wednesday.`},
    {id: 'scooters', mode: 'scoot', secs: 8, title: 'Every light is a parked scooter',
      text: () => `${app.scooters() ? `${num(app.scooters())} Lime scooters are` : 'Lime’s scooters are'} waiting around the city right now. Orange ones are almost out of battery.`},
    {id: 'you', mode: 'bike', title: 'Now it’s your turn', text: () => 'Pick the station you use, and Last Bike Standing will tell you when to leave before its bikes run out.'},
  ];
  let at = 0, clockAt = 0, waited = 0, paused = false, started = false, wrote = 0;

  const ICON = {pause: 'M7 5h4v14H7zM13 5h4v14h-4z', play: 'M8 5v14l11-7z', back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7'};
  const btn = (k, icon, label) => `<button type="button" data-do="${k}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"${icon === 'back' || icon === 'next' ? ' class="stroke"' : ''}><path d="${ICON[icon]}"/></svg></button>`;
  function draw() {
    const s = SCENES[at], last = at === SCENES.length - 1;
    box.innerHTML = `<div class="storytop"><div class="progress">${SCENES.map((x, i) => `<button type="button" data-scene="${i}" aria-label="${esc(x.title)}"${i === at ? ' aria-current="step"' : ''}><i style="width:${i < at ? 100 : 0}%"></i></button>`).join('')}</div>
        <button type="button" data-do="link">Copy link</button><button type="button" data-do="skip">${last ? 'Close' : 'Skip'}</button></div>
      <div class="tale">${s.date ? '<p class="now"><b></b><span></span></p>' : ''}<h1>${esc(s.title)}</h1><p class="say" aria-live="polite"></p>
        <div class="does">${last ? '<button type="button" class="primary" data-do="pick">Pick my station</button><button type="button" data-do="skip">Explore the map</button>' : btn('back', 'back', 'Previous scene') + btn('pause', paused ? 'play' : 'pause', paused ? 'Play' : 'Pause') + btn('next', 'next', 'Next scene')}</div></div>`;
    wrote = 0;
  }
  function go(i, focus) {
    at = Math.max(0, Math.min(SCENES.length - 1, i)); clockAt = waited = 0; started = false;
    const s = SCENES[at]; history.replaceState(null, '', '#story=' + s.id); document.title = `${s.title} | Last Bike Standing`;
    app.setMode(s.mode || 'bike');
    if (s.date) { Object.assign(st, {live: false, date: s.date, day: s.date === SAT ? 1 : 0, min: s.from}); loadRides(s.date, S).catch(() => {}); }
    else Object.assign(st, {live: true, date: null}, app.now());
    if (s.cam) map.easeTo({...s.cam(), duration: app.calm ? 0 : s.secs * 1000, easing: t => 1 - (1 - t) ** 3}); else if (s.mode === 'bike') map.easeTo({...app.view(), duration: app.calm ? 0 : 3000});
    draw(); app.paint();
    if (focus) box.querySelector(`[data-do="${focus}"]`)?.focus({preventScroll: true});
  }
  const story = {
    start(id) {
      if (!st.telling) { st.telling = true; paused = app.calm; $('app').classList.add('telling'); box.hidden = false; map.resize(); for (const d of [WED, SAT, STORM]) loadRides(d, S).catch(() => {}); }
      try { localStorage.setItem(SEEN, '1'); } catch { /* private window */ }
      go(Math.max(0, SCENES.findIndex(s => s.id === id)));
    },
    end() {
      if (!st.telling) return;
      st.telling = false; $('app').classList.remove('telling'); box.hidden = true; box.replaceChildren(); map.resize();
    },
    tick(ms) {
      const s = SCENES[at], step = Math.min(100, ms) / 1000;
      if (!started) {   // wait for the rides, and at first for the map, but never for long
        waited += step; if ((s.date && !got(s.date) || at === 0 && !map.areTilesLoaded()) && waited < 6) return;
        started = true; app.paint();
      }
      if (!paused && s.secs) clockAt += step;
      if (s.date) st.min = s.from + (s.to - s.from) * (app.calm ? .6 : Math.min(1, clockAt / s.secs));
      wrote -= ms;
      if (wrote <= 0) {   // words and towers don't need every frame
        wrote = 200; if (s.date) app.paint();
        const say = box.querySelector('.say'), t = !s.date || got(s.date) ? s.text() : 'This day’s rides could not load.'; if (say.textContent !== t) say.textContent = t;
        if (s.date) { box.querySelector('.now b').textContent = clock(Math.floor(st.min / 5) * 5); box.querySelector('.now span').textContent = got(s.date) ? `${num(out(s.date, st.min))} riding` : ''; }
      }
      const bar = box.querySelectorAll('.progress i')[at]; if (bar) bar.style.width = (s.secs ? Math.min(100, clockAt / s.secs * 100) : 100) + '%';
      if (s.secs && clockAt >= s.secs) go(at + 1);
    }
  };
  const pause = () => { paused = !paused; const b = box.querySelector('[data-do=pause]'); if (b) { b.setAttribute('aria-label', paused ? 'Play' : 'Pause'); b.querySelector('path').setAttribute('d', ICON[paused ? 'play' : 'pause']); } };
  box.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.scene) return go(+b.dataset.scene);
    const k = b.dataset.do;
    if (k === 'back' || k === 'next') go(at + (k === 'next' ? 1 : -1), k); else if (k === 'pause') pause();
    else if (k === 'skip') app.home(); else if (k === 'pick') { app.home(); app.pickStation(); }
    else if (k === 'link') { try { await navigator.clipboard.writeText(location.href); app.toast('Link copied'); } catch { app.toast('Copy the address from your browser bar'); } }
  };
  addEventListener('keydown', e => {
    if (!st.telling) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); go(at + (e.key === 'ArrowRight' ? 1 : -1)); }
    else if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); pause(); }
  });
  return story;
}
