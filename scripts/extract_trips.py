"""Turn one of Lyft's monthly trip CSVs into compact per-day JSON for timelapse.html.

    python3 scripts/extract_trips.py 202611-baywheels-tripdata.csv 2026-11-04 2026-11-10 2026-11-07

Monthly files: https://s3.amazonaws.com/baywheels-data/ (published ~1 week after month end).
Writes data/trips-YYYY-MM-DD.json: {date, stations:[[name,lat,lng]],
trips:[[start_s,end_s,slat*1e5,slng*1e5,elat*1e5,elng*1e5,is_ebike,start_idx,end_idx,is_member]]}
"""
import csv, json, math, os, random, sys

src, days = sys.argv[1], set(sys.argv[2:])
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
random.seed(1)


def secs(s):
    h, m, x = s[11:].split(":")
    return int(h) * 3600 + int(m) * 60 + int(float(x))


data = {d: {"st": {}, "trips": []} for d in days}
for r in csv.DictReader(open(src)):
    d = r["started_at"][:10]
    if d not in days:
        continue
    try:
        sl, sg, el, eg = (float(r[k]) for k in ("start_lat", "start_lng", "end_lat", "end_lng"))
    except ValueError:
        continue
    s, e = secs(r["started_at"]), secs(r["ended_at"])
    if r["ended_at"][:10] != d:
        e += 86400
    if e <= s or e - s > 3 * 3600:
        continue
    D = data[d]

    def stn(key, name, la, lo):
        if not key:
            return -1
        if key not in D["st"]:
            D["st"][key] = [len(D["st"]), name, round(la, 5), round(lo, 5)]
        return D["st"][key][0]

    si = stn(r["start_station_id"], r["start_station_name"], sl, sg)
    ei = stn(r["end_station_id"], r["end_station_name"], el, eg)
    # dockless coords are published rounded to 0.01 deg: spread them inside that cell
    if si < 0 and len(r["start_lat"]) <= 6:
        sl += random.uniform(-.005, .005); sg += random.uniform(-.005, .005)
    if ei < 0 and len(r["end_lat"]) <= 6:
        el += random.uniform(-.005, .005); eg += random.uniform(-.005, .005)
    if math.hypot(sl - el, (sg - eg) * .79) < 0.0005:
        continue
    D["trips"].append([s, e, round(sl * 1e5), round(sg * 1e5), round(el * 1e5), round(eg * 1e5),
                       int(r["rideable_type"] == "electric_bike"), si, ei, int(r["member_casual"] == "member")])

for d, D in data.items():
    D["trips"].sort()
    st = [None] * len(D["st"])
    for i, n, a, b in D["st"].values():
        st[i] = [n, a, b]
    json.dump({"date": d, "stations": st, "trips": D["trips"]},
              open(os.path.join(out, f"trips-{d}.json"), "w"), separators=(",", ":"))
    print(d, len(D["trips"]), "trips")
