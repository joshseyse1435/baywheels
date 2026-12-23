import {esc, num, clock, OPC} from './util.js';

const path = (v, X, Y) => v.map((y, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(y).toFixed(1)}`).join('');

// Rides out and in through the day at one station, with a marker at the chosen time.
export function dayCurve(f, min) {
  const W = 320, H = 104, B = 84, max = Math.max(1, ...f[0], ...f[1]);
  const X = i => (i + .5) / 24 * W, Y = v => B - v / max * (B - 10);
  const x = min / 1440 * W;
  return `<svg class="curve" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rides leaving and arriving by hour">
    <path d="${path(f[0], X, Y)}L${X(23)} ${B}L${X(0)} ${B}Z" fill="var(--out)" opacity=".18"/>
    <path d="${path(f[1], X, Y)}" fill="none" stroke="var(--in)" stroke-width="2"/>
    <path d="${path(f[0], X, Y)}" fill="none" stroke="var(--out)" stroke-width="2"/>
    <line x1="${x}" x2="${x}" y1="4" y2="${B}" stroke="var(--ink)" stroke-dasharray="2 3"/>
    ${[6, 12, 18].map(h => `<text x="${h / 24 * W}" y="${H - 4}" text-anchor="middle">${clock(h * 60)}</text>`).join('')}</svg>`;
}

// Monthly trips by operator since 2017, with a readout that follows the pointer.
export function raceChart(el, city) {
  const months = city.months.slice(0, -1); // the newest month is still filling up
  const n = months.length, names = Object.keys(city.ops);
  const readout = document.createElement('div'), box = document.createElement('div');
  readout.className = 'readout'; el.replaceChildren(readout, box);
  const label = m => new Date(m + '-15T12:00').toLocaleDateString('en-US', {month: 'long', year: 'numeric'});
  const show = i => {
    readout.innerHTML = `<b>${label(months[i])}</b>` + names.filter(o => city.ops[o][i]).sort((a, b) => city.ops[b][i] - city.ops[a][i])
      .map(o => `<span><i style="background:${OPC[o]}"></i>${esc(o)} ${num(city.ops[o][i])}</span>`).join('');
  };
  const draw = () => {
    const W = Math.max(300, box.clientWidth), H = W < 560 ? 260 : 380, L = 44, R = W < 560 ? 12 : 64, T = 12, B = H - 26;
    const max = Math.max(...names.flatMap(o => city.ops[o].slice(0, n)));
    const X = i => L + i / (n - 1) * (W - L - R), Y = v => B - v / max * (B - T);
    const ticks = [0, 200000, 400000, 600000].filter(v => v <= max);
    box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Monthly trips by company, 2017 to 2026">
      ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${v ? v / 1000 + 'k' : 0}</text>`).join('')}
      ${months.map((m, i) => m.endsWith('-01') && (W > 560 || +m.slice(2, 4) % 2 === 0) ? `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${m.slice(0, 4)}</text>` : '').join('')}
      ${names.map(o => { // break the line where a company was not operating
        let d = '', on = false;
        for (let i = 0; i < n; i++) { const v = city.ops[o][i]; if (v) { d += `${on ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; on = true; } else on = false; }
        return `<path d="${d}" fill="none" stroke="${OPC[o]}" stroke-width="${o === 'Lyft' || o === 'Lime' ? 3 : 1.8}" stroke-linejoin="round" stroke-linecap="round"/>`;
      }).join('')}
      ${W < 560 ? '' : ['Lyft', 'Lime', 'Spin'].map((o, k) => `<text x="${W - R + 8}" y="${Y(city.ops[o][n - 1]) + (k === 0 ? -4 : k === 1 ? 14 : 4)}" fill="${OPC[o]}" class="lab">${o}</text>`).join('')}
      <line class="cross" y1="${T}" y2="${B}" stroke="var(--ink)" stroke-dasharray="2 3"/></svg>`;
    const svg = box.firstElementChild, cross = svg.querySelector('.cross');
    const move = i => { cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); show(i); };
    svg.onpointermove = e => move(Math.max(0, Math.min(n - 1, Math.round((e.offsetX - L) / (W - L - R) * (n - 1)))));
    svg.onpointerleave = () => move(n - 1);
    move(n - 1);
  };
  new ResizeObserver(draw).observe(box);
}

// Rides per day, wet days in blue.
export function dailyChart(el, city) {
  const max = Math.max(...city.daily.map(d => d[1]));
  el.innerHTML = `<div class="days">${city.daily.map(([d, n, r]) => {
    const t = new Date(d + 'T12:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'});
    return `<i class="${r >= 5 ? 'wet' : ''}" style="height:${n / max * 100}%" title="${t}: ${num(n)} rides${r ? `, ${r} mm rain` : ''}"></i>`;
  }).join('')}</div><div class="axis"><span>September</span><span>October</span><span>November</span></div>`;
}

export function weekHeat(el, city) {
  const max = Math.max(...city.hourdow.flat()), D = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  el.innerHTML = `<div class="heat">${city.hourdow.map((row, w) => `<b>${D[w]}</b>` + row.map((v, h) =>
    `<i style="--v:${(v / max).toFixed(3)}" title="${D[w]} ${clock(h * 60)}: about ${num(v)} rides"></i>`).join('')).join('')}
    <b></b>${Array.from({length: 24}, (_, h) => `<span>${h % 6 === 0 ? clock(h * 60) : ''}</span>`).join('')}</div>`;
}
