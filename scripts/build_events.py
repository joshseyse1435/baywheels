"""Event replays and forecast spread for Fogline. Run after build_app_data.py, with the same ride files:

    python3 -I scripts/build_events.py <month.csv>...

Writes app/data/events.json and app/data/day-<event>.json. Each event is compared with the median of ordinary
days of the same weekday within four weeks (no holidays, other events or days with 5 mm of rain or more).
Prints the forecast spread used in app/js/forecast.js.
"""
import collections, csv, datetime, json, math, os, statistics, sys
from multiprocessing import Pool

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "data")
S = json.load(open(os.path.join(OUT, "stations.json")))
CITY = json.load(open(os.path.join(OUT, "city.json")))
IDX = {s["id"]: i for i, s in enumerate(S)}
HOL = set(CITY["holidays"])
RAIN = {d[0]: d[2] or 0 for d in CITY["daily"]}
# id, date, title, what happened, place name, lon, lat, metres, source label, source url
EVENTS = [
    ("giants", "2026-09-25", "Giants vs. Dodgers", "A Friday night rivalry game at Oracle Park, first pitch 7:15 pm.", "Oracle Park", -122.3893, 37.7786, 650, "MLB schedule", "https://www.mlb.com/giants/schedule/2026-09"),
    ("bluegrass", "2026-10-03", "Hardly Strictly Bluegrass", "The free three-day festival filled the meadows of Golden Gate Park.", "the festival meadows", -122.4838, 37.7698, 1100, "KQED", "https://www.kqed.org/arts/13991930/hardly-strictly-2026-lineup-my-morning-jacket-gillian-welch-kathleen-edwards"),
    ("fleetweek", "2026-10-10", "Fleet Week air show", "The Blue Angels headlined a noon to 4 pm air show off Marina Green.", "Marina Green", -122.4405, 37.8060, 1100, "KQED", "https://www.kqed.org/news/12103039/fleet-week-2026-practice-schedule-blue-angels-ship-tours-where-events"),
    ("halloween", "2026-10-31", "Halloween Saturday", "Halloween fell on a Saturday.", "the Mission and Castro", -122.4270, 37.7615, 1300, "", ""),
    ("storm", "2026-11-18", "The November 18 storm", "Downtown got 2.31 inches of rain, a record for the date, with flooded streets.", "the whole city", None, None, 0, "Local News Matters", "https://localnewsmatters.org/2026/11/18/san-francisco-deluged-by-heavy-rain-flooding-as-city-fields-record-number-of-911-calls/"),
    ("thanksgiving", "2026-11-26", "Thanksgiving Day", "Offices closed and the commute disappeared.", "the whole city", None, None, 0, "", ""),
]
GAMES = {"2026-09-%02d" % d for d in (7, 8, 9, 11, 12, 13, 21, 22, 23, 25, 26, 27)}
DAYS = {e[1]: e[0] for e in EVENTS}
SKIP = HOL | set(DAYS) | {"2026-10-02", "2026-10-04", "2026-10-09", "2026-10-11"}


def scan(path):
    outs, ins, city, rides = collections.Counter(), collections.Counter(), collections.Counter(), collections.defaultdict(list)
    with open(path, newline="") as fh:
        rd = csv.reader(fh)
        col = {c: i for i, c in enumerate(next(rd))}
        T, A, B, SI, EI, LA, LO = (col[c] for c in ("rideable_type", "started_at", "ended_at", "start_station_id", "end_station_id", "start_lat", "start_lng"))
        for r in rd:
            sid = r[SI]
            if not sid.startswith("SF-") and (sid or not r[LA] or not (37.70 <= float(r[LA]) <= 37.84 and -122.53 <= float(r[LO]) <= -122.35)):
                continue
            a, b = r[A], r[B]
            d, m, m2 = a[:10], int(a[11:13]) * 60 + int(a[14:16]), int(b[11:13]) * 60 + int(b[14:16])
            i, j = IDX.get(sid), IDX.get(r[EI])
            city[d, m // 60] += 1
            if i is not None:
                outs[i, d, m // 30] += 1
            if j is not None:
                ins[j, b[:10], m2 // 30] += 1
            if d in DAYS and i is not None and j is not None and i != j:
                dur = m2 - m + (1440 if b[:10] != d else 0)
                if 0 < dur < 120:
                    rides[d].append([m, dur, i, j, int(r[T] == "electric_bike")])
    return outs, ins, city, dict(rides)


def metres(s, lon, lat):
    return math.hypot((s["lon"] - lon) * 88000, (s["lat"] - lat) * 111000)


if __name__ == "__main__":
    outs, ins, city, rides = collections.Counter(), collections.Counter(), collections.Counter(), {}
    with Pool(min(3, len(sys.argv) - 1)) as p:
        for o, i, c, r in p.imap_unordered(scan, sys.argv[1:]):
            outs.update(o); ins.update(i); city.update(c); rides.update(r)
    days = sorted({d for d, _ in city})
    events = []
    for (id_, date, title, text, place, lon, lat, rad, src, url) in EVENTS:
        day = datetime.date.fromisoformat(date)
        base = [d for d in days if d not in SKIP and RAIN.get(d, 0) < 5 and datetime.date.fromisoformat(d).weekday() == day.weekday()
                and abs((datetime.date.fromisoformat(d) - day).days) <= 28 and not (id_ == "giants" and d in GAMES)]
        near = [i for i, s in enumerate(S) if lon and metres(s, lon, lat) <= rad]
        med = lambda f: [round(statistics.median(f(d, h) for d in base), 1) for h in range(24)]
        tot = lambda d, h: city[d, h]
        arr = lambda d, h: sum(ins[i, d, 2 * h] + ins[i, d, 2 * h + 1] for i in near)
        dep = lambda d, h: sum(outs[i, d, 2 * h] + outs[i, d, 2 * h + 1] for i in near)
        e = dict(id=id_, date=date, title=title, text=text, place=place, src=src, url=url, base=len(base),
                 city=[[tot(date, h) for h in range(24)], med(tot)], total=[sum(tot(date, h) for h in range(24)), statistics.median(sum(tot(d, h) for h in range(24)) for d in base)])
        if near:
            e.update(c=[lon, lat], near=near, arr=[[arr(date, h) for h in range(24)], med(arr)], dep=[[dep(date, h) for h in range(24)], med(dep)])
        gain = [a - b for a, b in zip(*(e["dep"] if near else e["city"]))]
        e["peak"] = max(range(24), key=lambda h: gain[h]) if near else 9
        rows = sorted(rides[date])
        json.dump(rows, open(os.path.join(OUT, "day-%s.json" % id_), "w"), separators=(",", ":"))
        events.append(e)
        print(date, title, "base", len(base), "city", e["total"], "stations", len(near), "rides", len(rows))
        if near:
            print("  arrivals", sum(e["arr"][0]), "vs", round(sum(e["arr"][1])), " by hour", [(h, a, b) for h, (a, b) in enumerate(zip(*e["arr"])) if a > 10 and a > 1.8 * b])
            print("  departs ", sum(e["dep"][0]), "vs", round(sum(e["dep"][1])), " by hour", [(h, a, b) for h, (a, b) in enumerate(zip(*e["dep"])) if a > 10 and a > 1.8 * b])
    json.dump(events, open(os.path.join(OUT, "events.json"), "w"), separators=(",", ":"), ensure_ascii=False)
    # Forecast spread: how much a station's net change varies around its typical value, per ride expected
    wk = [d for d in days if d not in SKIP and datetime.date.fromisoformat(d).weekday() < 5 and RAIN.get(d, 0) < 5][-45:]
    for span in (1, 2, 4, 6, 8):
        num = den = 0
        for i in range(len(S)):
            for b in range(14, 44, 6):
                x = [sum(ins[i, d, b + k] - outs[i, d, b + k] for k in range(span)) for d in wk]
                v = [sum(ins[i, d, b + k] + outs[i, d, b + k] for k in range(span)) for d in wk]
                if sum(v) / len(v) >= 1:
                    num += statistics.pvariance(x); den += sum(v) / len(v)
        print("spread", span * 30, "min:", round(num / den, 2))
