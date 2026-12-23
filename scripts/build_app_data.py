"""Build everything the Fogline app reads (app/data/) from public sources.

    python3 scripts/build_app_data.py 202609-lyftbikes-tripdata.csv 202610-baywheels-tripdata.csv 202611-baywheels-tripdata.csv

Ride files: https://s3.amazonaws.com/baywheels-data/ (unzip first). Everything else is fetched:
Lyft GBFS station list, SF neighborhood shapes, 311 complaints and citations (data.sf.gov, public domain),
SFMTA monthly trips by operator, Open-Meteo daily weather. Only summaries are written, plus three real
days of dock-to-dock rides (station index and minute only) for the animation.
"""
import collections, csv, datetime, io, json, os, statistics, subprocess, sys, urllib.parse
from concurrent.futures import ThreadPoolExecutor

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "data")
HOLIDAYS = {"2026-09-07", "2026-10-12", "2026-11-11", "2026-11-26", "2026-11-27"}
REPLAY = {"wd": "2026-10-14", "sat": "2026-10-17", "sun": "2026-10-18"}  # dry, ordinary days
OPS = {"Bay Wheels": "Lyft", "Lyft": "Lyft", "Lime": "Lime", "Spin": "Spin"}


def get(url, **q):
    if q:
        url += "?" + urllib.parse.urlencode({"$" + k: v for k, v in q.items()})
    # curl uses the system trust store; python.org builds on macOS ship without root certificates
    return subprocess.run(["curl", "-sSfL", "--max-time", "60", url], check=True, capture_output=True).stdout.decode("utf-8-sig")


SOC = "https://data.sf.gov/resource/"
SEL = "organization_name,analysis_neighborhood,date_trunc_ym(created_date) as m,count(*) as n"
GRP = "organization_name,analysis_neighborhood,m"
with ThreadPoolExecutor(6) as ex:
    jobs = dict(
        info=ex.submit(get, "https://gbfs.lyft.com/gbfs/2.3/bay/en/station_information.json"),
        hoods=ex.submit(get, SOC + "j2bu-swwd.geojson", limit=100),
        comp=ex.submit(get, SOC + "24s2-n3bu.json", select=SEL, group=GRP, limit=50000),
        cite=ex.submit(get, SOC + "yub4-8dgt.json", select=SEL, group=GRP, limit=50000),
        trips=ex.submit(get, "https://transtat.sfmta.com/t/public/views/EMSTrips/SharedMobilityTotalTripsTable.csv"),
        wx=ex.submit(get, "https://archive-api.open-meteo.com/v1/archive?latitude=37.775&longitude=-122.419"
                     "&start_date=2026-09-01&end_date=2026-11-30&daily=precipitation_sum,temperature_2m_max&timezone=America%2FLos_Angeles"),
    )
    raw = {k: j.result() for k, j in jobs.items()}


# ---- neighborhoods ----
def simplify(p, eps):
    if len(p) < 3:
        return p
    (x1, y1), (x2, y2) = p[0], p[-1]
    dx, dy = x2 - x1, y2 - y1
    L = (dx * dx + dy * dy) ** .5
    best, at = -1, 0
    for i in range(1, len(p) - 1):
        x, y = p[i]
        d = abs(dy * (x - x1) - dx * (y - y1)) / L if L else ((x - x1) ** 2 + (y - y1) ** 2) ** .5
        if d > best:
            best, at = d, i
    return [p[0], p[-1]] if best < eps else simplify(p[:at + 1], eps)[:-1] + simplify(p[at:], eps)


def inside(x, y, ring):
    c, j = False, len(ring) - 1
    for i in range(len(ring)):
        (xi, yi), (xj, yj) = ring[i], ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


sys.setrecursionlimit(10000)
hoods, feats = [], []
for f in sorted(json.loads(raw["hoods"])["features"], key=lambda f: f["properties"]["nhood"]):
    polys = [[[tuple(pt[:2]) for pt in ring] for ring in poly] for poly in f["geometry"]["coordinates"]]
    big = max(polys, key=lambda p: len(p[0]))[0]
    hoods.append(dict(name=f["properties"]["nhood"], polys=polys))
    slim = []
    for poly in polys:
        rings = []
        for ring in poly:
            h = len(ring) // 2  # split the closed ring so its ends differ
            s = simplify(ring[:h + 1], 6e-5)[:-1] + simplify(ring[h:], 6e-5)
            if len(s) >= 4:
                rings.append([[round(a, 5), round(b, 5)] for a, b in s])
        if rings:
            slim.append(rings)
    xs, ys = [p[0] for p in big], [p[1] for p in big]
    feats.append(dict(type="Feature", id=len(feats), properties=dict(
        name=f["properties"]["nhood"], c=[round((min(xs) + max(xs)) / 2, 5), round((min(ys) + max(ys)) / 2, 5)]),
        geometry=dict(type="MultiPolygon", coordinates=slim)))


def hood_of(x, y):
    for i, h in enumerate(hoods):
        if any(inside(x, y, p[0]) for p in h["polys"]):
            return i
    return min(range(len(hoods)), key=lambda i: min((x - a) ** 2 + (y - b) ** 2 for p in hoods[i]["polys"] for a, b in p[0]))


# ---- stations: today's SF docks ----
S = [dict(id=s["short_name"], uuid=s["station_id"], name=s["name"], lon=round(s["lon"], 6), lat=round(s["lat"], 6),
          cap=s.get("capacity", 0), hood=hood_of(s["lon"], s["lat"]))
     for s in json.loads(raw["info"])["data"]["stations"] if (s.get("short_name") or "").startswith("SF-")]
S.sort(key=lambda s: s["id"])
IDX = {s["id"]: i for i, s in enumerate(S)}
n = len(S)


def daytype(d):
    w = datetime.date.fromisoformat(d).weekday()
    return 2 if w == 6 else 1 if w == 5 else None if d in HOLIDAYS else 0


DT = {}
for k in range(91):
    d = (datetime.date(2026, 9, 1) + datetime.timedelta(k)).isoformat()
    DT[d] = daytype(d)

flow = [[[[0] * 24, [0] * 24] for _ in range(3)] for _ in range(n)]  # station, daytype, out/in, hour
seen = [set() for _ in range(n)]
net = [collections.defaultdict(collections.Counter) for _ in range(n)]  # station, day, 5-min bin from 5am
pairs, pairmin = collections.Counter(), collections.defaultdict(list)
hoodpair, hoodmin = collections.Counter(), collections.defaultdict(list)
hourdow = [[0] * 24 for _ in range(7)]
daily, ebikes, members, mins = collections.Counter(), collections.Counter(), collections.Counter(), []
replay = {k: [] for k in REPLAY}
rday = {v: k for k, v in REPLAY.items()}
rides = docked = 0

for path in sys.argv[1:]:
    with open(path, newline="") as fh:
        rd = csv.reader(fh)
        col = {c: i for i, c in enumerate(next(rd))}
        T, A, B, SI, EI, LA, LO, M = (col[c] for c in ("rideable_type", "started_at", "ended_at", "start_station_id",
                                                     "end_station_id", "start_lat", "start_lng", "member_casual"))
        for r in rd:
            sid = r[SI]
            if not sid.startswith("SF-"):
                if sid or not r[LA] or not (37.70 <= float(r[LA]) <= 37.84 and -122.53 <= float(r[LO]) <= -122.35):
                    continue
            a, b = r[A], r[B]
            d = a[:10]
            if d not in DT:
                continue
            rides += 1
            daily[d] += 1
            ebikes[d] += r[T] == "electric_bike"
            members[d] += r[M] == "member"
            ha, ma = int(a[11:13]), int(a[14:16])
            hb, mb = int(b[11:13]), int(b[14:16])
            hourdow[datetime.date(int(d[:4]), int(d[5:7]), int(d[8:])).weekday()][ha] += 1
            dur = (hb * 60 + mb) - (ha * 60 + ma) + (1440 if b[:10] != d else 0)
            i, j = IDX.get(sid), IDX.get(r[EI])
            if i is not None:
                seen[i].add(d)
                if DT[d] is not None:
                    flow[i][DT[d]][0][ha] += 1
                if DT[d] == 0 and 5 <= ha < 11:
                    net[i][d][(ha * 60 + ma - 300) // 5 + 1] += 1
            if j is not None and b[:10] in DT:
                e = b[:10]
                seen[j].add(e)
                if DT[e] is not None:
                    flow[j][DT[e]][1][hb] += 1
                if DT[e] == 0 and 5 <= hb < 11:
                    net[j][e][(hb * 60 + mb - 300) // 5 + 1] -= 1
            if i is not None and j is not None and 0 < dur < 120:
                docked += 1
                mins.append(dur)
                if i != j:
                    pairs[i, j] += 1
                    pairmin[i, j].append(dur)
                    p = (S[i]["hood"], S[j]["hood"])
                    hoodpair[p] += 1
                    hoodmin[p].append(dur)
                    if d in rday:
                        replay[rday[d]].append([ha * 60 + ma, dur, i, j, int(r[T] == "electric_bike")])

wx = json.loads(raw["wx"])["daily"]
rain = dict(zip(wx["time"], wx["precipitation_sum"]))
temp = dict(zip(wx["time"], wx["temperature_2m_max"]))


def pct(v, p):
    v = sorted(v)
    k = (len(v) - 1) * p
    lo = int(k)
    return round(v[lo] + (v[min(lo + 1, len(v) - 1)] - v[lo]) * (k - lo), 1)


dest = collections.defaultdict(list)
for (i, j), c in pairs.items():
    dest[i].append((c, j))
for i, s in enumerate(S):
    # a day counts once the station has opened and had any ride
    nd = [sum(1 for d in seen[i] if DT[d] == t) for t in range(3)]
    s["days"] = nd
    s["f"] = [[[round(v / nd[t], 2) if nd[t] else 0 for v in flow[i][t][k]] for k in (0, 1)] for t in range(3)]
    wk, we = s["f"][0], [[(a + b) / 2 for a, b in zip(s["f"][1][k], s["f"][2][k])] for k in (0, 1)]
    act = sum(wk[0]) + sum(wk[1])
    s["perday"] = round(sum(wk[0]), 1)
    ao, ai = sum(wk[0][7:10]), sum(wk[1][7:10])
    nm = s["name"].lower()
    if nd[0] < 5 or act < 2:
        s["kind"] = "new"
    elif "bart" in nm or "caltrain" in nm or "ferry" in nm:
        s["kind"] = "transit"
    elif (sum(we[0]) + sum(we[1])) / act > 1.2:
        s["kind"] = "weekend"
    elif ai and ai / (ao + ai) > .6:
        s["kind"] = "work"
    elif ao and ao / (ao + ai) > .6:
        s["kind"] = "home"
    else:
        s["kind"] = "allday"
    used = [d for d in seen[i] if DT[d] == 0 and (rain.get(d) or 0) < 2]
    if len(used) >= 8:
        cur = []
        for d in used:
            run, c = 0, []
            for k in range(73):
                run += net[i][d].get(k, 0)
                c.append(run)
            cur.append(c)
        s["am"] = [[pct([c[k] for c in cur], q) for k in range(73)] for q in (.5, .75)]
        s["amdays"] = len(used)
    s["to"] = [[j, c, round(statistics.median(pairmin[i, j]))] for c, j in sorted(dest[i], reverse=True)[:8]]

# ---- operators ----
monthly = collections.Counter()
for r in csv.DictReader(io.StringIO(raw["trips"])):
    m = datetime.datetime.strptime(r["Month of TRIP_START_DATE"], "%B %Y").strftime("%Y-%m")
    monthly[m, r["Provider Name"]] += int(r["Number of Records"].replace(",", ""))
months = sorted({m for m, _ in monthly})
ops = sorted({o for _, o in monthly}, key=lambda o: -sum(v for (m, p), v in monthly.items() if p == o))


def reports(txt):
    by_m, by_h, last = collections.Counter(), collections.Counter(), collections.Counter()
    hi = {h["name"]: i for i, h in enumerate(hoods)}
    rows = json.loads(txt)
    top = max(r["m"][:7] for r in rows if r.get("m"))
    y, mo = map(int, top.split("-"))
    since = f"{y - 1}-{mo:02d}"  # the 12 months ending at the newest month
    for r in rows:
        o = OPS.get(r.get("organization_name"))
        if not o or not r.get("m"):
            continue
        m, k = r["m"][:7], int(r["n"])
        by_m[m, o] += k
        if m > since and r.get("analysis_neighborhood") in hi:
            by_h[hi[r["analysis_neighborhood"]], o] += k
    ms = sorted({m for m, _ in by_m})
    return dict(months=ms, series={o: [by_m[m, o] for m in ms] for o in ("Lyft", "Lime", "Spin")}, since=since, until=top,
                hoods=[{o: by_h[i, o] for o in ("Lyft", "Lime", "Spin")} for i in range(len(hoods))])


hs = [dict(name=h["name"], out=[0, 0, 0], docks=0, stations=0) for h in hoods]
for s in S:
    h = hs[s["hood"]]
    h["docks"] += s["cap"]
    h["stations"] += 1
    for t in range(3):
        h["out"][t] += sum(s["f"][t][0])
for h in hs:
    h["out"] = [round(x) for x in h["out"]]

city = dict(
    built=datetime.date.today().isoformat(), rides=rides, docked=docked, stations=n, median=statistics.median(mins),
    span=[min(daily), max(daily)], months=months, ops={o: [monthly.get((m, o), 0) for m in months] for o in ops},
    daily=[[d, daily[d], rain.get(d), temp.get(d), round(ebikes[d] / daily[d], 3), round(members[d] / daily[d], 3)] for d in sorted(daily)],
    holidays=sorted(HOLIDAYS), hourdow=[[round(v / sum(1 for d in DT if datetime.date.fromisoformat(d).weekday() == w)) for v in row]
                                       for w, row in enumerate(hourdow)],
    routes=[[i, j, c, round(statistics.median(pairmin[i, j]))] for (i, j), c in pairs.most_common(40)],
    hoods=hs, hoodroutes=[[a, b, c, round(statistics.median(hoodmin[a, b]))] for (a, b), c in hoodpair.most_common() if c >= 20],
    complaints=reports(raw["comp"]), citations=reports(raw["cite"]), replay=REPLAY)


def dump(name, o):
    p = os.path.join(OUT, name)
    json.dump(o, open(p, "w"), separators=(",", ":"))
    print(f"{name:16} {os.path.getsize(p) / 1024:7.0f} KB")


dump("stations.json", S)
dump("city.json", city)
dump("hoods.json", dict(type="FeatureCollection", features=feats))
for k in replay:
    replay[k].sort()
    dump(f"day-{k}.json", replay[k])
print(rides, "rides", docked, "dock to dock |", n, "stations", collections.Counter(s["kind"] for s in S))
