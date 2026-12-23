// The Events panel: what Giants and Warriors games do to bike riding, the schedule ahead, and what rides cost.
import {esc, num, clock} from './util.js';
const day = (d, o = {weekday: 'short', month: 'short', day: 'numeric'}) => new Date(d + 'T12:00').toLocaleDateString('en-US', o);
const usd = v => '$' + v.toFixed(2);
const short = t => t.replace(/^(St\. Louis|San Diego|Minnesota|Los Angeles|Memphis|Phoenix|Miami|Orlando|New Orleans|Boston|Dallas|Denver|LA|Houston|Brooklyn|New York|Detroit|Chicago|Sacramento|Charlotte|Milwaukee|Oklahoma City|San Antonio|Indiana|Washington|Portland|Cleveland|Atlanta|Philadelphia|Toronto|Utah|Golden State|Arizona|Colorado|Cincinnati|Pittsburgh|Kansas City|Texas|Seattle|Tampa Bay|Baltimore|Las Vegas) /, '');
export const gameTitle = (g, T) => `${short(g.opp)} at ${T[g.team].team}`;

// Two lines over time. now: minute to mark. marks: [[x, label]]
export function curve([real, usual], {x0, step, marks = [], now = null, name}) {
  const W = 300, H = 104, n = real.length, max = Math.max(4, ...real, ...usual), X = t => (t - x0) / (step * n) * W, Y = v => H - 16 - v / max * (H - 26);
  const pts = a => a.map((v, i) => v == null ? '' : `${X(x0 + (i + .5) * step).toFixed(1)},${Y(v).toFixed(1)}`).filter(Boolean).join(' ');
  const last = usual.findLastIndex(v => v != null);
  return `<svg class="curve" viewBox="0 0 ${W} ${H}" role="img" aria-label="${name}"><polygon points="${X(x0 + .5 * step)},${Y(0)} ${pts(usual)} ${X(x0 + (last + .5) * step)},${Y(0)}" fill="#3f6468"/><polyline points="${pts(real)}" fill="none" stroke="#ff8a4c" stroke-width="2.5" stroke-linejoin="round"/>
    ${marks.map(([t, l, side]) => `<line x1="${X(t)}" x2="${X(t)}" y1="8" y2="${Y(0)}" stroke="#9db4b3" stroke-dasharray="2 3"/><text x="${X(t)}" y="${H - 2}" text-anchor="${side || 'middle'}">${l}</text>`).join('')}${now == null ? '' : `<line x1="${X(now)}" x2="${X(now)}" y1="0" y2="${Y(0)}" stroke="#edf3f0" stroke-width="2"/>`}</svg>`;
}
const keys = (a, b) => `<div class="keys"><span><i style="background:#ff8a4c"></i>${a}</span><span><i style="background:#3f6468"></i>${b}</span></div>`;
const item = (hash, title, sub, val) => `<li><button data-go="${hash}"><b>${esc(title)}</b><small>${esc(sub)}</small><em>${val}</em></button></li>`;

export function teamPanel(k, G, events, {date, min, near, days}) {
  const tabs = `<div class="tabs" role="group" aria-label="Kind of event">${[['sf', 'Giants'], ['gs', 'Warriors'], ['x', 'Other days']].map(([id, t]) => `<button type="button" data-team="${id}" aria-pressed="${id === k}">${t}</button>`).join('')}</div>`;
  if (k === 'x') return tabs + `<p class="lead">A festival, an air show and a record storm each left a mark on how the city rode.</p><ul class="list">${events.map(e => { const c = Math.round((e.total[0] / e.total[1] - 1) * 100); return item('e=' + e.id, e.title, day(e.date), `${c > 0 ? '+' : '−'}${Math.abs(c)}%`); }).join('')}</ul><p class="note">Citywide rides compared with a normal day of the same weekday. Pick one to replay it.</p>`;
  const t = G.teams[k], next = G.ahead.filter(g => g.team === k && (g.date > date || (g.date === date && g.start + 150 > min))), g = next[0], [a, b] = t.pay, today = g?.date === date;
  const per = t.pay.map((p, i) => p.spend / (i ? days[k] : t.n));
  return tabs + `<p class="lead">After a ${t.team} game, about ${num(t.left[0])} bikes leave the docks around ${t.place} in 90 minutes. Normally it’s ${num(t.left[1])}.</p>
    ${g ? `<div class="next"><small>${today ? (g.start > min ? 'Today' : 'Happening now') : 'Next home game'}</small><b>${esc(gameTitle(g, G.teams))}</b><span>${today ? '' : day(g.date) + ', '}${clock(g.start)} at ${t.place}</span>${today && near ? `<p>${num(near.b)} bikes and ${num(near.d)} open docks are within a short walk right now.${g.start > min ? ` Dry games usually bring about ${num(t.came[0])} riders in during the two hours before.` : ''}</p>` : ''}</div>` : ''}
    <h3>Leaving ${t.place}</h3>${keys('Game day', 'Normal day')}${curve(t.dep, {x0: -180, step: 15, marks: [[-120, '2 h before'], [0, 'Start'], [150, '2½ h in']], name: `Bikes leaving every 15 minutes, game day compared with normal`})}
    <h3>Arriving</h3>${curve(t.arr, {x0: -180, step: 15, marks: [[-120, '2 h before'], [0, 'Start'], [150, '2½ h in']], name: 'Bikes arriving every 15 minutes, game day compared with normal'})}
    <h3>What riders pay</h3><table class="odds"><thead><tr><th>In the 90 minutes after</th><th>Game</th><th>Normal</th></tr></thead><tbody>
      <tr><td>Riders without a membership</td><td>${num(a.guests * 100)}%</td><td>${num(b.guests * 100)}%</td></tr><tr><td>Their typical ride</td><td>${usd(a.fare)}</td><td>${usd(b.fare)}</td></tr><tr><td>Their fares, all together</td><td>$${num(per[0])}</td><td>$${num(per[1])}</td></tr></tbody></table>
    <p class="note">Lyft’s price feed lists one flat rate, with no game day surge: $1 to unlock plus 49¢ a minute on an e-bike or 19¢ on a classic. Games earn more because more people pay full price. Fares are our estimate from ride lengths, before tax. Day passes would lower them.</p>
    <h3>Replay a game</h3><ul class="list">${G.past.filter(x => x.team === k).reverse().map(x => item('e=' + x.id, short(x.opp), `${day(x.date)}, ${clock(x.start)}${x.rain ? ', rainy' : ''}`, `${num(x.left[0])} left`)).join('')}</ul>
    ${next.length > 1 ? `<h3>Coming up</h3><ul class="list plain">${next.slice(1, 7).map(x => `<li><b>${esc(short(x.opp))}</b><small>${day(x.date)}, ${clock(x.start)}</small></li>`).join('')}</ul>` : ''}
    <p class="note">Averages of ${t.n} dry home games this fall, compared with the same weekdays without a game. Only Lyft bikes, only docks within about 700 yards. Schedule from ${k === 'sf' ? 'MLB' : 'ESPN'}, checked ${day(G.asof)}, so times may change.</p>`;
}
export function gamePanel(e, min, moved) {
  const q = Math.floor(min / 15), sum = (a, w) => a[w].slice(Math.max(0, q - 1), q + 3).reduce((n, v) => n + v, 0), left = [sum(e.dep, 0), sum(e.dep, 1)], came = [sum(e.arr, 0), sum(e.arr, 1)];
  const cut = a => a.map(x => x.slice(24)), opt = {x0: 360, step: 15, now: Math.max(360, min), marks: [[e.start, 'Start', 'end'], [e.end, 'End', 'start']]};
  return `<a class="back" href="#events">All games</a><h2>${esc(e.title)}</h2><p class="sub">${day(e.date, {weekday: 'long', month: 'long', day: 'numeric'})}, ${clock(e.start)}${e.att ? `, ${num(e.att)} fans` : ''}${e.rain ? ', rainy' : ''}</p>
    <p class="lead" style="margin-top:14px">Around ${clock(Math.floor(min / 5) * 5)}, ${num(left[0])} bikes an hour are leaving ${esc(e.place)} and ${num(came[0])} are arriving. A normal ${e.dow} has ${num(left[1])} and ${num(came[1])}.</p>
    <h3>Leaving</h3>${keys('This day', 'Normal ' + e.dow)}${curve(cut(e.dep), {...opt, name: 'Bikes leaving through the day'})}<h3>Arriving</h3>${curve(cut(e.arr), {...opt, name: 'Bikes arriving through the day'})}
    ${moved}<p class="note">In the 90 minutes after the game, ${num(e.left[0])} bikes left. A normal ${e.dow} has ${num(e.left[1])}. Rides between docks only.</p>`;
}
