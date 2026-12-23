// Small helpers shared by every module.
export const $ = id => document.getElementById(id);
export const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const num = n => Math.round(n).toLocaleString('en-US');
export const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
export const clock = m => {
  m = ((Math.round(m) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), r = m % 60;
  return `${h % 12 || 12}${r ? ':' + String(r).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
};
export const metres = (a, b) => {
  const k = Math.PI / 180, x = (b[0] - a[0]) * k * Math.cos((a[1] + b[1]) / 2 * k), y = (b[1] - a[1]) * k;
  return Math.hypot(x, y) * 6371000;
};
export const walkMin = m => Math.max(1, Math.round(m * 1.25 / 80));
// Value of an hourly profile at a minute of the day, blended between hour centres.
export const at = (f, min) => {
  const x = (min - 30) / 60, i = Math.floor(x), u = x - i;
  return f[(i + 24) % 24] * (1 - u) + f[(i + 25) % 24] * u;
};
// Current day type (0 weekday, 1 Saturday, 2 Sunday) and minute in San Francisco.
export function sfNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23'})
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  return {day: p.weekday === 'Sat' ? 1 : p.weekday === 'Sun' ? 2 : 0, min: +p.hour * 60 + +p.minute};
}
export const DAYS = ['weekday', 'Saturday', 'Sunday'];
// Live filters, which combine: [noun, icon, what to count at a station, list heading]. AMOUNTS are the choices for "at least".
export const NEEDS = {
  bikes: ['bike', 'M6 13a4 4 0 1 0 0 8 4 4 0 0 0 0-8M18 13a4 4 0 1 0 0 8 4 4 0 0 0 0-8M6 17l4-8h6l2 8M10 9l4 8M15 5h2l-1 4', v => v.b, 'Plenty of bikes'],
  ebikes: ['e-bike', 'M13 3 6 13h5l-1 8 7-10h-5z', v => v.e, 'Most e-bikes'],
  classic: ['classic bike', 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 4v16M4 12h16', v => v.b - v.e, 'Most classic bikes'],
  docks: ['open dock', 'M6 4v16M6 4h7a4.5 4.5 0 0 1 0 9H6', v => v.d, 'Most open docks'],
};
export const AMOUNTS = [1, 2, 3, 4, 5, 6, 8, 10, 15];
export const OPC = {Lyft: '#f29bd0', Lime: '#a6e05c', Spin: '#ff8a4c', Jump: '#e4574f', Bird: '#9fb4b3', Revel: '#6fa8dc', Skip: '#d9c36a'};
