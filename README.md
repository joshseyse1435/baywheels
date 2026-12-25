# San Francisco scooter counts

How many Lime scooters are parked in each part of San Francisco, saved about every 5 minutes. Recording began on December 22, 2026, with long gaps until late on December 24.
GitHub adds to this branch by itself (`.github/workflows/record.yml` on `main`). There are gaps when a job stops early or Lime's feed is down.

**Location data from Lime**, from its public San Francisco feed. The city's scooter permit (FY25-26, Appendix 3) lets the public
"use, modify, and share the data from the API without restriction beyond attribution", so keep the credit to Lime if you reuse this.

## Format

`scooters/<date>.json` is one day in San Francisco time, one row per snapshot:

    [[1016, {"23.41": 3, "23.42": 1}], [1021, {...}]]

- `1016` is minutes after midnight, so 4:56 pm.
- `"23.41"` is a patch of the city roughly 250 m across: row 23, column 41. `app/js/grid.js` on `main` turns it into coordinates (`centre('23.41')`).
- `3` is how many scooters were parked there. Scooters being ridden, reserved or out of service aren't counted.

`scooters/index.json` lists the days: `{date: [first minute, last minute, snapshots]}`.

Only counts are kept, never individual scooters or their ids. A patch gains or loses scooters through rides and when Lime's crews move them.

## Add your own

See [CONTRIBUTING.md](../../blob/main/CONTRIBUTING.md).
