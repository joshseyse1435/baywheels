# Bay Wheels

## Last Bike Standing (the app)

Live at https://lastbikestanding.vercel.app. Every push to `main` updates it.

`app/` is the full app: a live 3D map of San Francisco's bikes, typical weekday/Saturday/Sunday patterns by the minute,
moving riders, a trip planner, station and neighborhood pages, scooter complaints and citations, and the city in numbers.
Plain JavaScript with no build step.

    node scripts/dev.mjs    # then open http://localhost:8770

It has three modes. **Get there** compares an e-bike, a classic bike and a scooter door to door, with hills and cost (`js/trip.js`).
**Bikes** is Lyft: live docks, typical days, moving riders, bike and dock forecasts (`js/forecast.js`). **Scooters** is Lime: every parked
scooter at its reported position (`/api/scooters`, a small function in `api/` because Lime's feed can't be read from a browser),
plus a gaining/losing timeline built from our own recordings. It is flat and seen from above, like city lights at night.

**Any day:** the calendar (`js/calendar.js`) opens any day of rides from September to November 2026, plus days we recorded. Each day is one
60-90 KB file, `app/data/days/<date>.bin`, 5 bytes a ride, written by `scripts/build_days.py <trip csv>...` and read by `js/days.js`. For
scooters, only recorded days can be opened.

**Filters:** on live bikes, minimums for bikes, e-bikes, classic bikes and open docks combine (`NEEDS` in `js/util.js`).

**My station:** `js/mine.js` turns the live count and forecast into "Leave by 7:55 am". The choice stays in the browser's localStorage.
Adding a work station also checks docks at the other end, and "Alert me" watches both for 4 hours (`js/commute.js`). Alerts are notifications
shown by the open page through `sw.js`; nothing runs on a server, so they stop when the page closes. `site.webmanifest` makes it installable.

**The story:** `js/story.js` plays seven scenes on the map in about a minute, on a first visit or from `#story`. Each scene has a link
(`#story=dawn`, `rush`, `home`, `park`, `storm`, `scooters`, `you`). Its numbers are computed from the ride data; the days are set at the top of the file.

**3D:** `js/scene.js` is one WebGL layer inside MapLibre: bike towers, ride arcs and moving riders, sharing depth with
real terrain (AWS Terrain Tiles, drawn 1.5x) and OpenStreetMap buildings. `scripts/build_city3d.py` rebuilds `ground.json` and `towers.json`.

**Recordings:** neither company publishes past positions or dock counts, so we record them.
- *Scooters:* `.github/workflows/record.yml` records on GitHub around the clock (`scripts/record_loop.sh`, every 5 minutes; each run lasts
  almost 6 hours, then starts the next) and saves scooters per ~250 m cell on the
  [`recordings`](../../tree/recordings) branch, about 0.4 MB a day. The app reads them from there (`js/history.js`). Anyone can fork this or send
  counts to fill gaps: see [CONTRIBUTING.md](CONTRIBUTING.md). GitHub pauses the schedule if the repo sees no activity for 60 days.
- *Bikes:* while `dev.mjs` runs, bikes and docks per station go to `data/docks/` on this computer every 5 minutes, and Lyft's listed prices to
  `data/prices.json` when they change. They're git-ignored because [Lyft's terms](https://baywheels-assets.s3.amazonaws.com/data-license-agreement.html)
  don't allow publishing its data as a stand-alone dataset.

**Deploy to Vercel:** import this repo at https://vercel.com/new and press Deploy. `vercel.json` sets the folder and security headers.
Only `app/` and the `api/` function are served. After that, every push to `main` updates the site.

**Visits:** `js/visits.js` counts page loads with Vercel Web Analytics on the live site only, with everything after `#` removed.

**Links:** `#s=SF-J29` station, `#n=22` neighborhood, `#r=from,to` route, `#trip`, `#scooters`, `#story`, `#city`, `#about`.

**Refresh the data:** download the last three months of ride files, then
`python3 -I scripts/build_app_data.py <month.csv>...` rewrites `app/data/`, and `scripts/build_days.py` the calendar days. The three replay days are set in the script,
and the dates in the page text (`app/js/`) need updating to match.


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
- **Routes and hills:** FOSSGIS's free Valhalla server (`valhalla1.openstreetmap.de`), one request a second. Fine for a small site;
  a busy one should run its own or pay for a router.
- **Lime price:** $1 + $0.55/min as reported in Nov 2026, set by hand in `app/js/trip.js`. Lyft's comes from its live feed.
- **Weather:** Open-Meteo archive (central SF), used in `daily_trends.py`.
- **All operators, SF only (monthly):** SFMTA [Shared Mobility Trips](https://www.sfmta.com/reports/shared-mobility-trips),
  saved as `data/sf-monthly-trips.csv` (month, operator, vehicle, trips; Jul 2017 on). Covers Lyft, Lime, Spin and past
  operators. The latest month is partial. Lyft counts run 2-5% above Lyft's own ride files for Oct-Nov 2026.
- **Lime live feed:** https://data.lime.bike/api/partners/v2/gbfs/san_francisco/gbfs.json. [Lime's terms](https://www.li.me/legal/public-gbfs-terms)
  restrict display, storage and combining except where local rules allow it. San Francisco's
  [FY25-26 scooter permit](https://www.sfmta.com/projects/powered-scooter-share-program-permit) (Appendix 3) does: "The public shall be allowed to use,
  modify, and share the data from the API without restriction beyond attribution." Always credit Lime. This applies to San Francisco only.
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
