// "The city in numbers" and "About" pages.
import {esc, num, clock, OPC} from './util.js';
import {raceChart, dailyChart, weekHeat} from './charts.js';

const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
const bar = (label, v, max, text, color) => `<li><span>${esc(label)}</span><span class="b" style="width:${Math.max(.5, v / max * 100)}%;background:${color}"></span><em>${text}</em></li>`;
const shell = (html, cls = '') => `<div class="bar"><a href="#">Back to the map</a></div><div class="page ${cls}">${html}</div>`;
const monthName = m => new Date(m + '-15T12:00').toLocaleDateString('en-US', {month: 'long', year: 'numeric'});

export function cityPage(el, city, S) {
  const k = city.months.length - 2, val = (o, i) => city.ops[o][i];           // newest complete month
  const ratio = val('Lime', k) / val('Lyft', k);
  const wd = city.daily.filter(d => { const w = new Date(d[0] + 'T12:00').getDay(); return w % 6 && d[0].startsWith('2026-11') && !city.holidays.includes(d[0]) && !(d[0] >= '2026-11-23' && d[0] <= '2026-11-27'); }); // one month, so the season doesn't pass for rain
  const wet = avg(wd.filter(d => d[2] >= 5).map(d => d[1])), dry = avg(wd.filter(d => d[2] < 1).map(d => d[1]));
  // complaints per 1,000 trips over the 12 months the complaint records cover
  const rate = src => ['Lime', 'Spin', 'Lyft'].map(o => {
    let c = 0, t = 0;
    src.months.forEach((m, i) => { if (m > src.since && m <= src.until) { c += src.series[o][i]; t += city.ops[o][city.months.indexOf(m)] || 0; } });
    return [o, c / t * 1000];
  });
  const cr = rate(city.complaints), top = o => city.hoods.map((h, i) => [h.name, city.complaints.hoods[i][o]]).sort((a, b) => b[1] - a[1]).slice(0, 7);
  const limeTop = top('Lime');
  const routes = city.routes.slice(0, 10);
  const hoods = city.hoods.map(h => [h.name, h.out[0]]).sort((a, b) => b[1] - a[1]).slice(0, 10);
  el.innerHTML = shell(`
    <h1>${ratio > .9 ? 'Lime scooters have nearly caught Lyft’s bikes' : 'San Francisco’s bikes and scooters in numbers'}</h1>
    <p>In ${monthName(city.months[k])}, San Franciscans took ${num(val('Lyft', k))} trips on Lyft’s bikes and ${num(val('Lime', k))} on Lime’s scooters. Two years earlier it was ${num(val('Lyft', k - 24))} and ${num(val('Lime', k - 24))}.</p>
    <div class="chart" id="race"></div>
    <section><h2>Wet November weekdays had ${Math.round((1 - wet / dry) * 100)}% fewer rides</h2>
      <p>Lyft bike rides per day in the city, September to November 2026. Blue days had at least 5 mm of rain. In November, dry weekdays averaged ${num(dry)} rides and wet ones ${num(wet)}, leaving out Thanksgiving week. That’s only a few weeks of days, so treat it as a rough guide.</p>
      <div class="chart" id="daily"></div></section>
    <section><h2>Two rush hours, then a slow weekend swell</h2><p>Average rides started each hour. Brighter is busier.</p><div class="chart" id="week"></div></section>
    <div class="two">
      <section><h2>The most-ridden routes</h2><p>Dock to dock, three months of rides. Pick one to see it on the map.</p>
        <div class="routes chart">${routes.map(([a, b, c, m]) => `<a href="#r=${S[a].id},${S[b].id}"><span><b>${esc(S[a].name)}</b><small>to ${esc(S[b].name)}, usually ${m} min</small></span><em>${num(c)}</em></a>`).join('')}</div></section>
      <section><h2>Where rides begin</h2><p>Average rides from docks per weekday, by neighborhood.</p>
        <ul class="bars chart">${hoods.map(([n, v]) => bar(n, v, hoods[0][1], num(v), 'var(--ok)')).join('')}</ul></section>
    </div>
    <div class="two">
      <section><h2>Scooters draw most of the complaints</h2><p>311 complaints per 1,000 trips, for the 12 months to ${monthName(city.complaints.until)}.</p>
        <ul class="bars chart">${cr.map(([o, v]) => bar(o, v, Math.max(...cr.map(x => x[1])), v.toFixed(1), OPC[o])).join('')}</ul></section>
      <section><h2>Most Lime complaints come from ${esc(limeTop[0][0])}</h2><p>Lime complaints by neighborhood over the same 12 months.</p>
        <ul class="bars chart">${limeTop.map(([n, v]) => bar(n, v, limeTop[0][1], num(v), OPC.Lime)).join('')}</ul></section>
    </div>
    <section><p>Sources: SFMTA monthly trips, Lyft ride records, City of San Francisco 311 and citation records, Open-Meteo weather. <a href="#about">How it all works</a></p></section>`);
  raceChart(el.querySelector('#race'), city);
  dailyChart(el.querySelector('#daily'), city);
  weekHeat(el.querySelector('#week'), city);
}

const hourChart = ([real, usual], color) => {
  const max = Math.max(...real, ...usual);
  return `<div class="hours" role="img" aria-label="Rides by hour that day compared with a normal day">${real.map((v, h) => `<span title="${clock(h * 60)}: ${num(v)}, normally ${num(usual[h])}"><i style="height:${v / max * 100}%;background:${color}"></i><u style="bottom:${usual[h] / max * 100}%"></u></span>`).join('')}</div><div class="hourlab"><span>12 am</span><span>6 am</span><span>12 pm</span><span>6 pm</span></div>`;
};
export function eventsPage(el, city, S, events) {
  el.innerHTML = shell(`<h1>Days that moved the city</h1>
    <p>What a ballgame, a festival or a record storm did to bike riding this fall. Bars show rides that day, and the white marks show a normal day. Watch any of them on the map.</p>
    ${events.map(e => {
      const day = new Date(e.date + 'T12:00'), dow = day.toLocaleDateString('en-US', {weekday: 'long'}), date = day.toLocaleDateString('en-US', {weekday: 'long', month: 'long', day: 'numeric'});
      const [a, b] = e.total, ch = Math.round((a / b - 1) * 100), p = e.peak;
      const story = e.dep ? `In the ${clock(p * 60)} hour, ${num(e.dep[0][p])} rides left the docks around ${esc(e.place)}. A normal ${dow} has ${num(e.dep[1][p])}.` : `The city took ${num(a)} rides, ${Math.abs(ch)}% ${ch < 0 ? 'fewer' : 'more'} than a normal ${dow}.`;
      return `<section class="event"><div><h2>${esc(e.title)}</h2><p>${date}. ${esc(e.text)}${e.src ? ` <a href="${e.url}" target="_blank" rel="noopener">${esc(e.src)}</a>` : ''}</p><p class="story">${story}</p><a class="primary" href="#e=${e.id}">Watch it on the map</a></div><div class="chart">${hourChart(e.dep || e.city, e.dep ? 'var(--orange)' : 'var(--full)')}</div></section>`;
    }).join('')}
    <section><p>Lyft bike rides only. A normal day is the middle value of 3 to 6 ordinary days on the same weekday within four weeks. Other things may have been going on too, so these show what changed, not proof of why.</p></section>`);
}
export function aboutPage(el, city) {
  el.innerHTML = shell(`
    <h1>About Fogline</h1>
    <p>An independent map of San Francisco’s shared bikes and scooters. It is not affiliated with or endorsed by Lyft, Lime, Spin or the City.</p>
    <section><h2>What’s live and what’s typical</h2>
      <p>With the clock on Now, bike and dock counts come straight from Bay Wheels’ public feed and refresh every minute. At any other time you see averages from ${num(city.rides)} rides between September 1 and November 30, 2026. Holidays are left out.</p>
      <p>Colors at those times show whether a station is usually gaining or losing bikes. They can’t say how many bikes were there, because past dock counts aren’t published.</p></section>
    <section><h2>Moving riders</h2><p>Press play to watch real rides from Wednesday October 14, Saturday October 17 or Sunday October 18, 2026. Only rides between two docks are drawn, as gentle curves, because the actual streets aren’t recorded.</p></section>
    <section><h2>When the last bike goes</h2><p>For each station we look at dry weekday mornings and track bikes taken minus bikes returned from 5 am. The estimate is when the typical morning would use up the bikes there now. Vans restocking overnight can change it.</p></section>
    <section><h2>Scooter mode</h2><p>Each dot is one parked Lime scooter, at the position Lime reports, refreshed every minute. Scooters being ridden or out of service aren’t in the feed. Colors show how far the battery should go.</p>
      <p>Lime doesn’t publish past positions, so the day pattern comes from Fogline’s own recordings. They keep only how many scooters were in each patch of roughly 250 meters, never individual scooters. A patch gains or loses scooters through rides and when Lime’s crews move them.</p>
      <p>San Francisco’s scooter permit requires this feed to be open for the public to use and share, with attribution. Spin suspended service in the city on December 1, 2026, so it appears only in trip totals, complaints and citations.</p>
      <p>Complaints and citations count reports. They depend on who reports and where officers patrol, as well as on how people park.</p></section>
    <section><h2>Get me there</h2><p>For each choice we find the closest bike or scooter with enough charge and the closest open dock, then ask a street router for a route with its hills. Classic bikes get a flatter route. Bike times come from typical speeds on real San Francisco rides, and the scooter’s speed is our assumption. Lyft’s prices come from its live feed. Lime doesn’t publish its price in its feed, so ours is a reported one from November 2026. Memberships, taxes and out-of-area fees aren’t included.</p></section>
    <section><h2>Will there be a bike?</h2><p>The forecast starts from the bikes there now and plays out a typical day’s arrivals and departures. We checked it once against real counts, 2 hours 43 minutes ahead on Saturday December 19: it expected about 30 empty stations and 23 were. When it said 80% or more, a bike was there 96% of the time. That is one afternoon, so treat it as a guide.</p></section>
    <section><h2>Gaps</h2><p>We split the city into patches about 250 meters wide and check for a bike or scooter within 350 meters in a straight line, which is about a 5 minute walk on real streets.</p></section>
    <section><h2>Privacy</h2><p>There are no accounts, cookies or analytics. Near me uses your location inside this page only. If you choose to look up an address, that text is sent to OpenStreetMap’s search. Get me there also sends the pickup and drop-off points, including your destination for scooters, to a routing server run by FOSSGIS, a nonprofit. The map tiles, fonts and live feed come from OpenFreeMap, Google Fonts, unpkg and Lyft, which receive your IP address like any website.</p></section>
    <section><h2>Sources</h2><ul>
      <li>Street routes and hills from <a href="https://valhalla.openstreetmap.de/">Valhalla at FOSSGIS</a>, using OpenStreetMap</li>
      <li>Live scooter positions from <a href="https://www.li.me/">Lime</a>, under <a href="https://www.sfmta.com/projects/powered-scooter-share-program-permit">San Francisco’s scooter permit program</a></li>
      <li><a href="https://www.lyft.com/bikes/bay-wheels/system-data">Bay Wheels system data</a>, under its data license</li>
      <li><a href="https://www.sfmta.com/reports/shared-mobility-trips">SFMTA shared mobility trips</a></li>
      <li><a href="https://data.sf.gov/d/24s2-n3bu">Bike and scooter 311 complaints</a> and <a href="https://data.sf.gov/d/yub4-8dgt">citations</a>, City of San Francisco, public domain</li>
      <li><a href="https://open-meteo.com/">Open-Meteo</a> weather</li>
      <li><a href="https://openfreemap.org/">OpenFreeMap</a>, © <a href="https://openmaptiles.org/">OpenMapTiles</a>, data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a></li></ul></section>`, 'text');
}
