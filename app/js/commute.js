// The commute: docks where you're going, and alerts while Last Bike Standing is open.
import {clock, metres, plural} from './util.js';
import {forecast, chance} from './forecast.js';

// Minutes to ride from a to b: the usual time for that trip if it's a common one, else from the distance.
export const rideMin = (a, b, i) => a.to.find(x => x[0] === i)?.[2] ?? Math.max(3, Math.round(1 + metres(a.pos, b.pos) * 1.3 / 220));
// The end of the trip, if you left now. Returns {text, p: chance of an open dock}.
export function arrival(b, v, {day, min}, mins) {
  if (!v) return {text: '', p: 1};
  if (!v.on) return {text: `${b.name} isn’t taking bikes right now.`, p: 0};
  const p = forecast(b, v, day, min, mins).dock;
  return {p, text: `${b.name} has ${plural(v.d, 'open dock')}. If you left now, you’d get there around ${clock(Math.round((min + mins) / 5) * 5)}. Finding a dock: ${chance(p).replace('It’s a', 'a').toLowerCase()}.`};
}
// What an alert depends on. bike: 0 fine, 1 time to go, 2 none left. dock: 0 fine, 1 nearly full, 2 full.
export const status = (ans, v, end, vb) => ({bike: ans.level, dock: !end || !vb ? 0 : !vb.on || !vb.d ? 2 : vb.d <= 2 || end.p < .6 ? 1 : 0});
// Compares with the last check. Returns [what to say, what to remember]. Each step is announced once, so counts that wobble don't nag.
export function news(was, now, {a, b, ans, v, vb, otherBikes, otherDocks}) {
  const say = [];
  if (now.bike === 2 && was.bike < 2) say.push([`${a.name} is out of bikes`, otherBikes || 'No station nearby has bikes either.']);
  else if (now.bike < 2 && was.bike === 2) say.push([`Bikes are back at ${a.name}`, `${plural(v.b, 'bike')} there now.`]);
  else if (now.bike === 1 && !was.bike) say.push([ans.left > 1 ? `Leave in ${Math.round(ans.left)} minutes` : 'Leave now', `${plural(v.b, 'bike')} left at ${a.name}. ${ans.soon || ans.text}`]);
  if (now.dock > was.dock) say.push([now.dock === 2 ? `${b.name} is full` : `${b.name} is filling up`, `${now.dock === 2 ? 'There’s nowhere to park there right now.' : `${plural(vb.d, 'open dock')} left.`} ${otherDocks}`.trim()]);
  return [say, {bike: was.bike === 2 ? now.bike : Math.max(was.bike, now.bike), dock: Math.max(was.dock, now.dock)}];
}

// Asks to show notifications. True if they can appear outside the page.
let worker;
export async function allow() {
  if (!('Notification' in window)) return false;
  if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') return false;
  try { worker = await navigator.serviceWorker?.register('sw.js'); await navigator.serviceWorker?.ready; } catch { /* the plain kind below still works on computers */ }
  return true;
}
export async function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const o = {body, icon: 'icon-192.png', tag: title};
  try { worker ??= await navigator.serviceWorker?.getRegistration(); if (worker) await worker.showNotification(title, o); else new Notification(title, o); } catch { /* the page shows it too */ }
}
