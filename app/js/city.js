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

export function aboutPage(el, city) {
  el.innerHTML = shell(`
    <h1>About Last Bike Standing</h1>
    <p>An independent map of San Francisco’s shared bikes and scooters. It is not affiliated with or endorsed by Lyft, Lime, Spin or the City.</p>
    <section><h2>What’s live and what’s typical</h2>
      <p>With the clock on Now, bike and dock counts come straight from Bay Wheels’ public feed and refresh every minute. At other times you see a typical day, averaged from ${num(city.rides)} rides between September 1 and November 30, 2026. Holidays are left out. The calendar opens any single day from those three months.</p>
      <p>At those times, height shows how busy a station is and color shows whether it’s gaining or losing bikes. They can’t say how many bikes were there, because past dock counts aren’t published.</p></section>
    <section><h2>Moving riders</h2><p>Press play to watch real rides. A typical day replays Wednesday October 14, Saturday October 17 or Sunday October 18, 2026, and a calendar day replays its own. Only rides between two docks are drawn, as arcs, because the actual streets aren’t recorded.</p></section>
    <section><h2>When the last bike goes</h2><p>For each station we look at dry weekday mornings and track bikes taken minus bikes returned from 5 am. The estimate is when the typical morning would use up the bikes there now. Vans restocking overnight can change it.</p></section>
    <section><h2>My station</h2><p>The answer uses the same forecast as every station, starting from the bikes there now. “Leave by” is the last time a bike is at least 80% likely to be there, less your walk and up to 10 minutes to spare. “Likely to be empty” is when the chance drops below half. The forecast is based on September to November, so holidays and bad weather can throw it off. Your stations and walking times are saved in this browser only.</p>
      <p>Add a work station and Last Bike Standing also checks for open docks where you’re going, using usual ride times. Morning and evening swap by themselves.</p></section>
    <section><h2>Alerts</h2><p>“Alert me” checks the live counts every minute for 4 hours. It tells you when it’s time to leave, when your station runs out or gets bikes back, and when the docks where you’re going are nearly full. It works only while Last Bike Standing is open, because the checking happens on your own device. Phones pause pages once the screen is off, so alerts can be late or missed there. Nothing is sent to a server.</p></section>
    <section><h2>The story</h2><p><a href="#story">The one-minute story</a> replays real rides from Wednesday October 14, Saturday October 17 and the storm of Wednesday November 18, 2026. The scooters at the end are live.</p></section>
    <section><h2>Scooter mode</h2><p>Each dot is one parked Lime scooter, at the position Lime reports, refreshed every minute. Scooters being ridden or out of service aren’t in the feed. Orange ones should go less than 3 miles on the charge they have.</p>
      <p>Lime doesn’t publish past positions, so the timeline and calendar only cover what Last Bike Standing has recorded since December 22, 2026. Since December 24, a job on GitHub has saved the counts about every 5 minutes. December 22 to 24 have long gaps. <a href="https://github.com/joshseyse1435/baywheels/tree/recordings">Anyone can download them or add their own</a>. They keep only how many scooters were in each patch of roughly 250 meters, never individual scooters. A patch gains or loses scooters through rides and when Lime’s crews move them.</p>
      <p>San Francisco’s scooter permit requires this feed to be open for the public to use and share, with attribution. Spin suspended service in the city on December 1, 2026, so it appears only in trip totals, complaints and citations.</p>
      <p>Complaints and citations count reports. They depend on who reports and where officers patrol, as well as on how people park.</p></section>
    <section><h2>Get me there</h2><p>For each choice we find the closest bike or scooter with enough charge and the closest open dock, then ask a street router for a route with its hills. Classic bikes get a flatter route. Bike times come from typical speeds on real San Francisco rides, and the scooter’s speed is our assumption. Lyft’s prices come from its live feed. Lime doesn’t publish its price in its feed, so ours is a reported one from November 2026. Memberships, taxes and out-of-area fees aren’t included.</p></section>
    <section><h2>Will there be a bike?</h2><p>The forecast starts from the bikes there now and plays out a typical day’s arrivals and departures. We checked it once against real counts, 2 hours 43 minutes ahead on Saturday December 19: it expected about 30 empty stations and 23 were. When it said 80% or more, a bike was there 96% of the time. That is one afternoon, so treat it as a guide.</p></section>
    <section><h2>The 3D map</h2><p>Hills are real but drawn 1.5 times taller so you can read them. Building heights come from OpenStreetMap. Bike towers are scaled to be visible, not to match the buildings. Rides are drawn as arcs from dock to dock, because actual paths aren’t recorded.</p></section>
    <section><h2>Privacy</h2><p>There are no accounts or cookies. We count visits with Vercel Web Analytics, which records the time, the page, the site you came from, your approximate city, and your browser and device type, without a lasting ID. We never send it your stations, searches or exact location. Near me uses your location inside this page only. If you choose to look up an address, that text is sent to OpenStreetMap’s search. Get me there also sends the pickup and drop-off points, including your destination for scooters, to a routing server run by FOSSGIS, a nonprofit. The map tiles, fonts and live feed come from OpenFreeMap, Google Fonts, unpkg and Lyft, which receive your IP address like any website.</p></section>
    <section><h2>Sources</h2><ul>
      <li>Terrain from <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles on AWS</a>, buildings from OpenStreetMap</li>
      <li>Street routes and hills from <a href="https://valhalla.openstreetmap.de/">Valhalla at FOSSGIS</a>, using OpenStreetMap</li>
      <li>Live scooter positions from <a href="https://www.li.me/">Lime</a>, under <a href="https://www.sfmta.com/projects/powered-scooter-share-program-permit">San Francisco’s scooter permit program</a></li>
      <li><a href="https://www.lyft.com/bikes/bay-wheels/system-data">Bay Wheels system data</a>, under its data license</li>
      <li><a href="https://www.sfmta.com/reports/shared-mobility-trips">SFMTA shared mobility trips</a></li>
      <li><a href="https://data.sf.gov/d/24s2-n3bu">Bike and scooter 311 complaints</a> and <a href="https://data.sf.gov/d/yub4-8dgt">citations</a>, City of San Francisco, public domain</li>
      <li><a href="https://open-meteo.com/">Open-Meteo</a> weather</li>
      <li><a href="https://openfreemap.org/">OpenFreeMap</a>, © <a href="https://openmaptiles.org/">OpenMapTiles</a>, data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a></li></ul></section>`, 'text');
}
