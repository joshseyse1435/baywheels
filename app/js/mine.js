// "My station": turns the live count into an answer. When do I have to leave?
import {clock, plural} from './util.js';
import {forecast} from './forecast.js';

const KEY = 'fogline.mine';
export const recallMine = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const saveMine = m => { try { if (m) localStorage.setItem(KEY, JSON.stringify(m)); else localStorage.removeItem(KEY); } catch { /* private window: it just won't be remembered */ } };

const five = m => Math.floor(m / 5) * 5, HOURS = 4;
// s: station, v: live count, day and min: now, walk: minutes to get there.
// Returns {title, text, level: 0 fine, 1 time to go, 2 no bikes, left: minutes until you should go, other: worth naming another station}
export function answer(s, v, {day, min}, walk) {
  if (!v) return {title: 'Waiting for the live count', text: '', level: 0};
  if (!v.on) return {title: 'Not renting right now', text: '', other: true, level: 2};
  const ahead = Array.from({length: HOURS * 6 + 1}, (_, i) => [i * 10, forecast(s, v, day, min, i * 10).bike]);
  if (!v.b) {
    const back = ahead.find(([, p]) => p >= .75);
    return {title: 'Empty right now', text: back ? `There’s usually a bike again by about ${clock(five(min + back[0] + 4))}.` : 'It may stay that way for a few hours.', other: true, level: 2};
  }
  const risky = ahead.find(([, p]) => p < .8), gone = ahead.find(([, p]) => p < .5);
  if (!risky) return {title: 'No rush', text: `${v.b === 1 ? 'It usually has' : 'There should be'} a bike here past ${clock(five(min + HOURS * 60))}.`, level: 0};
  const left = risky[0] - 10 - walk, text = gone ? `It’s likely to be empty by about ${clock(five(min + gone[0]))}.` : `After ${clock(five(min + risky[0]))}, there may not be one.`;
  if (left < 5) return {title: 'Leave now', text: `${plural(v.b, 'bike')} left, and they go quickly at this hour. ${text}`, soon: text, other: true, level: 1, left};
  return {title: `Leave by ${clock(five(min + left))}`, text, level: left < 8 ? 1 : 0, left};
}
// The evening before a weekday: what tonight's bikes mean for the morning. weekday: 0 Sunday to 6 Saturday, today.
export function morning(s, v, {min}, weekday, walk) {
  const early = min < 300, next = early ? weekday : (weekday + 1) % 7;
  if (!v?.on || !v.b || !s.am || !(early || min >= 1080) || next === 0 || next === 6) return '';
  const t = q => { const i = s.am[q].findIndex(x => x >= v.b); return i < 0 ? null : 300 + i * 5; }, mid = t(0), busy = t(1) ?? mid;
  const when = early ? 'this morning' : 'tomorrow morning', these = v.b === 1 ? 'this bike is' : `these ${v.b} bikes are`;
  if (busy == null) return `If ${these} still here at 5 am, you should be fine ${when}.`;
  return `If ${these} still here at 5 am, the last one could go by ${clock(busy)} ${when}. Leave by ${clock(five(busy - walk - 5))}.`;
}
