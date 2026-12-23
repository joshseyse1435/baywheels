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
export const KINDS = {
  home: ['Homes', 'People leave from here in the morning', 'M3 11 12 4l9 7M6 10v9h12v-9M10 19v-5h4v5'],
  work: ['Work', 'People ride here in the morning', 'M4 8h16v11H4zM9 8V5h6v3M4 13h16'],
  transit: ['Transit', 'Next to BART, Caltrain or the ferry', 'M6 4h12v12H6zM6 11h12M9 20l1.5-4M15 20l-1.5-4M9 13.5h.01M15 13.5h.01'],
  weekend: ['Weekend', 'Busier on weekends than weekdays', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2'],
  allday: ['All day', 'Steady both ways', 'M4 9h14l-4-4M20 15H6l4 4'],
};
export const OPC = {Lyft: '#f29bd0', Lime: '#a6e05c', Spin: '#ff8a4c', Jump: '#e4574f', Bird: '#9fb4b3', Revel: '#6fa8dc', Skip: '#d9c36a'};
