// Recorded dock counts: what a station really had at a given time on past days. Rows are [minute, {station: [bikes, open docks]}, loose bikes].
import {recordings, near} from './history.js';
export const dockLog = recordings('data/docks/');
export const docksOn = (date, min) => { const x = dockLog.of(date)[0]; return x ? near(x.rows, min, 15)?.[1] ?? null : null; };
export function docksAt(day, min) {
  const rows = dockLog.of(day).map(x => near(x.rows, min, 15)).filter(Boolean);
  return {bikes: id => rows.map(r => r[1][id]?.[0]).filter(x => x != null)};
}
