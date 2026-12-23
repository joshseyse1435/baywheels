# Bay Wheels

## Fogline (the app)

`app/` is the full app: a live map of San Francisco's bikes, typical weekday/Saturday/Sunday patterns by the minute,
moving riders, a ride planner, station and neighborhood pages, scooter complaints and citations, and the city in numbers.
Plain JavaScript with no build step.

    python3 -m http.server 8770 --bind 127.0.0.1 -d app    # then open http://localhost:8770

**Deploy to Vercel:** import this repo at https://vercel.com/new and press Deploy. `vercel.json` sets the folder and security headers.
Only `app/` is served. After that, every push to `main` updates the site.

**Links:** `#s=SF-J29` station, `#n=22` neighborhood, `#r=from,to` route, `#city`, `#about`.

**Refresh the data:** download the last three months of ride files, then
`python3 -I scripts/build_app_data.py <month.csv>...` rewrites `app/data/`. The three replay days are set in the script,
and the dates in the page text (`app/js/`) need updating to match.

Lime's live feed is deliberately not used (see its terms below). Lime and Spin come from public city records.

## Earlier pages

Visualizations of Lyft's Bay Wheels bike share, from its public data.

    python3 serve.py      # then open http://127.0.0.1:8765

| Page | What it shows |
|---|---|
| `timelapse.html` | A full day of real trips animated, with stations rising as they gain or lose bikes. "Record video" saves an MP4/WebM (in Chrome). |
| `wake.html` | Enter your address: 3 nearest stations, bikes now, and when the last bike is usually taken on a weekday morning. |
| `live.html` | Live 3D map: column height = bikes, red empty → green full. Refreshes every minute. |
| `replay.html` | Friday Nov 6, 2026, 7 am–7 pm: estimated bike level at every station through the day. |

`serve.py` serves the pages and records a station snapshot every minute to `data/live/YYYY-MM-DD.jsonl`
(git-ignored), which `live.html` uses for "Replay today".

## Data sources (no API key needed)

- **Live (GBFS):** https://gbfs.lyft.com/gbfs/2.3/bay/gbfs.json — station info, station status, loose e-bikes.
  No history; bike IDs rotate after each ride, so single bikes can't be followed.
- **Trips:** https://s3.amazonaws.com/baywheels-data/ — one file per month, published about a week after it ends.
  Start/end time, station, coordinates, bike type, member or casual. No bike IDs.
- **Weather:** Open-Meteo archive (central SF), used in `daily_trends.py`.
- **All operators, SF only (monthly):** SFMTA [Shared Mobility Trips](https://www.sfmta.com/reports/shared-mobility-trips),
  saved as `data/sf-monthly-trips.csv` (month, operator, vehicle, trips; Jul 2017 on). Covers Lyft, Lime, Spin and past
  operators. The latest month is partial. Lyft counts run 2-5% above Lyft's own ride files for Oct-Nov 2026.
- **Lime live feed: do not store or combine.** [Lime's terms](https://www.li.me/legal/public-gbfs-terms) forbid keeping it over
  10 minutes, adding it to a dataset, or aggregating it with other companies' data without written agreement.
- **Address search:** OpenStreetMap Nominatim, called from the browser in `wake.html`.

## Scripts

Download a month from the trips bucket and unzip it, then:

- `scripts/extract_trips.py <month.csv> <YYYY-MM-DD>...` → `data/trips-*.json` for the time-lapse
- `scripts/build_replay.py data <station_information.json> <month.csv>` → `data/replay-*.json` (day set in the script)
- `scripts/daily_trends.py <month.csv>...` → `data/daily.json` (rides per day + weather)
- `scripts/fetch_sf_monthly.py` → `data/sf-monthly-trips.csv` (no download needed; re-run to refresh)
- `scripts/build_morning.py data/daily.json <month.csv>...` → `data/morning.json` (typical weekday-morning drain per station, for wake.html)

## Notes

- The replay's station levels are estimated: Lyft publishes rides, not past dock counts. Each station starts
  as close to half full as that day's rides allow; rebalancing-van moves aren't in the data.
- Dockless trip coordinates are published rounded to ~1 km; the time-lapse spreads them within that cell.
