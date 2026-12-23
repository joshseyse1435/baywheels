// The little calendar behind "Pick a day".
import {esc, num} from './util.js';
const key = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export const long = d => new Date(d + 'T12:00').toLocaleDateString('en-US', {weekday: 'long', month: 'long', day: 'numeric'});
let month = null, foot = '';
// days: Map(date → {v: 0..1 shade, text, mark, part})
export function drawCalendar(el, {days, picked, color, title, note, fresh, pick, close}) {
  if (fresh) month = null;
  const all = [...days.keys()].sort(), first = all[0]?.slice(0, 7), last = all.at(-1)?.slice(0, 7);
  if (!month || month < first || month > last) month = (picked || all.filter(d => !days.get(d).part).at(-1) || all.at(-1) || key(new Date().getFullYear(), new Date().getMonth(), 1)).slice(0, 7);
  const draw = focus => {
    const [y, m] = month.split('-').map(Number), lead = new Date(y, m - 1, 1).getDay(), n = new Date(y, m, 0).getDate(), say = d => `${long(d)}. ${days.get(d).text}`;
    foot = picked && days.has(picked) ? say(picked) : note;
    el.innerHTML = `<div class="calhead"><button type="button" data-step="-1" aria-label="Previous month"${month <= first || !first ? ' disabled' : ''}>‹</button><b aria-live="polite">${new Date(y, m - 1, 1).toLocaleDateString('en-US', {month: 'long', year: 'numeric'})}</b><button type="button" data-step="1" aria-label="Next month"${month >= last || !last ? ' disabled' : ''}>›</button></div>
      <div class="calgrid"><i>S</i><i>M</i><i>T</i><i>W</i><i>T</i><i>F</i><i>S</i>${'<span></span>'.repeat(lead)}${Array.from({length: n}, (_, i) => {
        const d = key(y, m - 1, i + 1), x = days.get(d);
        return `<button type="button" data-date="${d}"${x ? '' : ' disabled'} aria-pressed="${d === picked}" aria-label="${x ? esc(say(d)) : long(d) + ', no data'}" style="--c:${color};--v:${x ? (x.v * 62).toFixed(0) : 0}%"${x?.part ? ' class="part"' : ''}>${i + 1}${x?.mark ? '<u></u>' : ''}</button>`;
      }).join('')}</div><p>${esc(foot)}</p><small>${title}</small>`;
    if (focus) (el.querySelector(focus + ':not(:disabled)') || el.querySelector('[data-step]:not(:disabled)'))?.focus();
  };
  const tell = e => { const b = e.target.closest?.('[data-date]:not(:disabled)'); el.querySelector('p').textContent = b ? `${long(b.dataset.date)}. ${days.get(b.dataset.date).text}` : foot; };
  el.onmouseover = tell; el.onfocusin = tell; el.onmouseleave = tell;
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.step) { const [y, m] = month.split('-').map(Number); month = key(m + +b.dataset.step < 1 ? y - 1 : m + +b.dataset.step > 12 ? y + 1 : y, (m - 1 + +b.dataset.step + 12) % 12, 1).slice(0, 7); draw(`[data-step="${b.dataset.step}"]`); }
    else if (b.dataset.date) pick(b.dataset.date);
  };
  el.onkeydown = e => {
    if (e.key === 'Escape') { e.stopPropagation(); return close(); }
    const step = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7}[e.key], b = document.activeElement?.dataset?.date; if (!step || !b) return;
    e.preventDefault(); const list = [...el.querySelectorAll('[data-date]')], i = list.findIndex(x => x.dataset.date === b);
    for (let j = i + step; list[j]; j += step) if (!list[j].disabled) { list[j].focus(); break; }
  };
  draw();
}
export const rideText = (n, event) => `${num(n)} rides${event ? `. ${event}` : ''}`;
