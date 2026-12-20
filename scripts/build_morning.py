"""How fast each station drains on a normal weekday morning, for wake.html.

    python3 scripts/build_morning.py data/daily.json 202610-baywheels-tripdata.csv 202611-baywheels-tripdata.csv

For every station and every normal weekday the station was open (any ride that day; no rain >= 2 mm, not a holiday), counts net bikes taken
(departures minus arrivals) from 5:00 am, in 5-minute steps up to 11:00 am. Writes
data/morning.json with the 25th/50th/75th percentile curves per station, keyed by the station's
short_name (the id used in trip files and in GBFS station_information).
"""
import collections, csv, datetime, json, os, sys

daily_path, files = sys.argv[1], sys.argv[2:]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "morning.json")
A, B, STEP = 5 * 3600, 11 * 3600, 300
HOLIDAYS = {"2026-10-12", "2026-11-11", "2026-11-26", "2026-11-27"}
BINS = (B - A) // STEP + 1

weather = {r["date"]: r for r in json.load(open(daily_path))}
days = sorted(d for d, r in weather.items()
              if r["dow"] not in ("Sat", "Sun") and d not in HOLIDAYS and (r["rain_mm"] or 0) < 2)


def secs(s):
    return int(s[11:13]) * 3600 + int(s[14:16]) * 60 + int(float(s[17:]))


net = collections.defaultdict(lambda: collections.defaultdict(lambda: [0] * BINS))  # station -> day -> per-bin delta
names = {}
active = collections.defaultdict(set)  # station -> days it had any ride (skip days it didn't exist or was closed)
dayset = set(days)
for f in files:
    for r in csv.DictReader(open(f)):
        for key, ts, sign, nm in ((r["start_station_id"], r["started_at"], 1, r["start_station_name"]),
                                  (r["end_station_id"], r["ended_at"], -1, r["end_station_name"])):
            if not key or ts[:10] not in dayset:
                continue
            active[key].add(ts[:10])
            t = secs(ts)
            if A <= t < B:
                net[key][ts[:10]][(t - A) // STEP + 1] += sign
                names.setdefault(key, nm)


def pct(vals, p):
    v = sorted(vals)
    k = (len(v) - 1) * p
    lo = int(k)
    return v[lo] + (v[min(lo + 1, len(v) - 1)] - v[lo]) * (k - lo)


stations = {}
for key, per_day in net.items():
    curves = []
    used = [d for d in days if d in active[key]]
    if len(used) < 5:
        continue  # too little history to say anything
    for d in used:
        c, run = [], 0
        for x in per_day.get(d, [0] * BINS):
            run += x
            c.append(run)
        curves.append(c)
    stations[key] = {"name": names[key], "days": len(used),
                     "p25": [round(pct([c[i] for c in curves], .25), 1) for i in range(BINS)],
                     "p50": [round(pct([c[i] for c in curves], .50), 1) for i in range(BINS)],
                     "p75": [round(pct([c[i] for c in curves], .75), 1) for i in range(BINS)]}

json.dump({"start": A, "step": STEP, "days": days, "stations": stations}, open(out, "w"), separators=(",", ":"))
print(f"{len(stations)} stations from {len(days)} normal weekdays -> {out}")
