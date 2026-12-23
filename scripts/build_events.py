"""Event replays and forecast spread for Fogline. Run after build_app_data.py, with the same ride files:

    python3 -I scripts/build_events.py <month.csv>...

Writes app/data/events.json, app/data/games.json (Giants and Warriors home games: past effects and the schedule ahead)
and app/data/day-<event>.json. Each event is compared with the median of ordinary
days of the same weekday within four weeks (no holidays, other events or days with 5 mm of rain or more).
"""
import collections, csv, datetime, json, math, os, statistics, subprocess, sys, zoneinfo
from multiprocessing import Pool

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "data")
S = json.load(open(os.path.join(OUT, "stations.json")))
CITY = json.load(open(os.path.join(OUT, "city.json")))
IDX = {s["id"]: i for i, s in enumerate(S)}
HOL = set(CITY["holidays"])
RAIN = {d[0]: d[2] or 0 for d in CITY["daily"]}
# id, date, title, what happened, place name, lon, lat, metres, source label, source url
EVENTS = [
    ("bluegrass", "2026-10-03", "Hardly Strictly Bluegrass", "The free three-day festival filled the meadows of Golden Gate Park.", "the festival meadows", -122.4838, 37.7698, 1100, "KQED", "https://www.kqed.org/arts/13991930/hardly-strictly-2026-lineup-my-morning-jacket-gillian-welch-kathleen-edwards"),
    ("fleetweek", "2026-10-10", "Fleet Week air show", "The Blue Angels headlined a noon to 4 pm air show off Marina Green.", "Marina Green", -122.4405, 37.8060, 1100, "KQED", "https://www.kqed.org/news/12103039/fleet-week-2026-practice-schedule-blue-angels-ship-tours-where-events"),
    ("halloween", "2026-10-31", "Halloween Saturday", "Halloween fell on a Saturday.", "the Mission and Castro", -122.4270, 37.7615, 1300, "", ""),
    ("storm", "2026-11-18", "The November 18 storm", "Downtown got 2.31 inches of rain, a record for the date, with flooded streets.", "the whole city", None, None, 0, "Local News Matters", "https://localnewsmatters.org/2026/11/18/san-francisco-deluged-by-heavy-rain-flooding-as-city-fields-record-number-of-911-calls/"),
    ("thanksgiving", "2026-11-26", "Thanksgiving Day", "Offices closed and the commute disappeared.", "the whole city", None, None, 0, "", ""),
]
DAYS = {e[1]: e[0] for e in EVENTS}
SKIP = HOL | set(DAYS) | {"2026-10-02", "2026-10-04", "2026-10-09", "2026-10-11"}
VENUES = {"sf": dict(team="Giants", place="Oracle Park", c=[-122.3893, 37.7786], r=650), "gs": dict(team="Warriors", place="Chase Center", c=[-122.3877, 37.7680], r=650)}
MLB = "https://statsapi.mlb.com/api/v1/schedule?sportId=1&teamId=137&gameType=R,F,D,L,W&hydrate=gameInfo&startDate=%s&endDate=%s"
ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/gs/schedule?season=2027&seasontype=%d"
LONG = {"sf": 160, "gs": 140}   # minutes from start to finish when the league doesn't publish it (Warriors: assumed)


def schedule():
    get = lambda u: json.loads(subprocess.run(["curl", "-sSfL", "-m", "30", u], check=True, capture_output=True).stdout)
    def game(k, iso, opp, done, **x):
        t = datetime.datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(zoneinfo.ZoneInfo("America/Los_Angeles"))
        return dict(id="%s-%s" % (k, t.date()), team=k, date=str(t.date()), start=t.hour * 60 + t.minute, opp=opp, done=done, **x)
    out = []
    for a, b in (("2026-09-01", "2026-11-15"), ("2027-02-15", "2027-10-10")):
        for d in get(MLB % (a, b))["dates"]:
            for g in d["games"]:
                if g["venue"]["name"] == "Oracle Park" and g["status"]["detailedState"] in ("Final", "Completed Early", "Scheduled"):
                    i = g.get("gameInfo", {})
                    out.append(game("sf", g["gameDate"], g["teams"]["away"]["team"]["name"], g["status"]["abstractGameState"] == "Final", att=i.get("attendance"), long=i.get("gameDurationMinutes")))
    for kind in (1, 2):
        for e in get(ESPN % kind)["events"]:
            c = e["competitions"][0]
            if c.get("venue", {}).get("fullName") == "Chase Center" and not c.get("neutralSite"):
                away = next(x for x in c["competitors"] if x["homeAway"] == "away")
                out.append(game("gs", e["date"], away["team"]["displayName"], c["status"]["type"]["completed"], att=c.get("attendance"), long=None, pre=kind == 1))
    return sorted(out, key=lambda g: (g["date"], g["start"]))


def scan(job):
    path, want, spots = job
    leave = []
    outs, ins, city, rides = collections.Counter(), collections.Counter(), collections.Counter(), collections.defaultdict(list)
    with open(path, newline="") as fh:
        rd = csv.reader(fh)
        col = {c: i for i, c in enumerate(next(rd))}
        T, A, B, SI, EI, LA, LO = (col[c] for c in ("rideable_type", "started_at", "ended_at", "start_station_id", "end_station_id", "start_lat", "start_lng"))
        M = col["member_casual"]
        for r in rd:
            sid = r[SI]
            if not sid.startswith("SF-") and (sid or not r[LA] or not (37.70 <= float(r[LA]) <= 37.84 and -122.53 <= float(r[LO]) <= -122.35)):
                continue
            a, b = r[A], r[B]
            d, m, m2 = a[:10], int(a[11:13]) * 60 + int(a[14:16]), int(b[11:13]) * 60 + int(b[14:16])
            i, j = IDX.get(sid), IDX.get(r[EI])
            city[d, m // 60] += 1
            if i is not None:
                outs[i, d, m // 15] += 1
            if j is not None:
                ins[j, b[:10], m2 // 15] += 1
            dur = m2 - m + (1440 if b[:10] != d else 0)
            if i in spots and 0 < dur < 180:
                leave.append((i, d, m, dur, r[T] == "electric_bike", r[M] == "member"))
            if d in want and i is not None and j is not None and i != j:
                if 0 < dur < 120:
                    rides[d].append([m, dur, i, j, int(r[T] == "electric_bike")])
    return outs, ins, city, dict(rides), leave


def metres(s, lon, lat):
    return math.hypot((s["lon"] - lon) * 88000, (s["lat"] - lat) * 111000)


def study(days, outs, ins, rides, leave, games, around, busy):
    past, ahead = [], [{k: g[k] for k in ("id", "team", "date", "start", "opp")} for g in games if not g["done"]]
    fare = lambda x: 1 + (.49 if x[4] else .19) * x[3]
    pay = collections.defaultdict(list)
    for g in games:
        d, k = g["date"], g["team"]
        if not g["done"] or d not in days or d in HOL or g.get("pre") or any(x["id"] == g["id"] and x is not g for x in games):
            continue
        day = datetime.date.fromisoformat(d)
        base = [x for x in days if x not in SKIP and x not in busy and RAIN.get(x, 0) < 5 and datetime.date.fromisoformat(x).weekday() == day.weekday() and abs((datetime.date.fromisoformat(x) - day).days) <= 35]
        if len(base) < 2:
            print("no fair comparison for", g["id"], base); continue
        near = around[k]
        q = lambda c, x: [sum(c[i, x, b] for i in near) for b in range(96)]
        mean = lambda c: [round(sum(v) / len(base), 2) for v in zip(*(q(c, x) for x in base))]
        long = g["long"] or LONG[k]
        end = g["start"] + long
        row = dict(id=g["id"], team=k, date=d, start=g["start"], opp=g["opp"], att=g["att"], long=g["long"], end=end, rain=RAIN.get(d, 0) >= 5, base=len(base),
                   dep=[q(outs, d), mean(outs)], arr=[q(ins, d), mean(ins)])
        a, b = max(0, (g["start"] - 120) // 15), g["start"] // 15 + 1
        row["came"] = [sum(row["arr"][0][a:b]), round(sum(row["arr"][1][a:b]), 1)]
        a, b = (end - 15) // 15, min(96, (end + 75) // 15)
        row["left"] = [sum(row["dep"][0][a:b]), round(sum(row["dep"][1][a:b]), 1)]
        row["peak"] = max(range(max(0, g["start"] // 15), 96), key=lambda t: row["dep"][0][t] - row["dep"][1][t]) * 15
        for x in leave:
            if x[0] in near and end - 15 <= x[2] < end + 75:
                if x[1] == d: pay[k, 1].append(x)
                elif x[1] in base: pay[k, 0].append(x)
        json.dump(sorted(rides[d]), open(os.path.join(OUT, "day-%s.json" % g["id"]), "w"), separators=(",", ":"))
        past.append(row)
    teams = {}
    for k, v in VENUES.items():
        mine = [g for g in past if g["team"] == k and not g["rain"]]
        # quarter hours from three hours before the start to five hours after
        def curve(c, w): return [round(statistics.mean(x), 2) if x else None for x in ([g[c][w][g["start"] // 15 + t] for g in mine if 0 <= g["start"] // 15 + t < 96] for t in range(-12, 21))]
        def money(w):
            p = pay[k, w]; c = [x for x in p if not x[5]]
            return dict(rides=len(p), guests=round(len(c) / len(p), 3), minutes=statistics.median(x[3] for x in p), ebike=round(sum(x[4] for x in p) / len(p), 3), fare=round(statistics.median(map(fare, c)), 2), spend=round(sum(map(fare, c)), 0))
        teams[k] = dict(team=v["team"], place=v["place"], c=v["c"], near=around[k], n=len(mine), dep=[curve("dep", 0), curve("dep", 1)], arr=[curve("arr", 0), curve("arr", 1)],
                        came=[round(statistics.mean(g["came"][w] for g in mine), 1) for w in (0, 1)], left=[round(statistics.mean(g["left"][w] for g in mine), 1) for w in (0, 1)],
                        att=round(statistics.mean(g["att"] for g in mine if g["att"])), pay=[money(1), money(0)])
        t = teams[k]; print(v["team"], "games", t["n"], "came", t["came"], "left", t["left"], "att", t["att"], "\n  game", t["pay"][0], "\n  usual", t["pay"][1])
        for g in mine: print("   ", g["id"], g["opp"], g["start"], "end", g["end"], "came", g["came"], "left", g["left"], "peak", g["peak"], "base", g["base"])
    json.dump(dict(asof=str(datetime.date.today()), teams=teams, past=past, ahead=ahead), open(os.path.join(OUT, "games.json"), "w"), separators=(",", ":"), ensure_ascii=False)
    print("ahead", len(ahead), ahead[:2])


if __name__ == "__main__":
    outs, ins, city, rides, leave = collections.Counter(), collections.Counter(), collections.Counter(), {}, []
    games = schedule()
    GAMES = {g["date"] for g in games if g["done"]}
    around = {k: [i for i, s in enumerate(S) if metres(s, *v["c"]) <= v["r"]] for k, v in VENUES.items()}
    with Pool(min(3, len(sys.argv) - 1)) as p:
        for o, i, c, r, l in p.imap_unordered(scan, [(f, GAMES | set(DAYS), set(sum(around.values(), []))) for f in sys.argv[1:]]):
            outs.update(o); ins.update(i); city.update(c); rides.update(r); leave += l
    days = sorted({d for d, _ in city})
    events = []
    for (id_, date, title, text, place, lon, lat, rad, src, url) in EVENTS:
        day = datetime.date.fromisoformat(date)
        base = [d for d in days if d not in SKIP and RAIN.get(d, 0) < 5 and datetime.date.fromisoformat(d).weekday() == day.weekday()
                and abs((datetime.date.fromisoformat(d) - day).days) <= 28 and d not in GAMES]
        near = [i for i, s in enumerate(S) if lon and metres(s, lon, lat) <= rad]
        med = lambda f: [round(statistics.median(f(d, h) for d in base), 1) for h in range(24)]
        tot = lambda d, h: city[d, h]
        arr = lambda d, h: sum(ins[i, d, 4 * h + q] for i in near for q in range(4))
        dep = lambda d, h: sum(outs[i, d, 4 * h + q] for i in near for q in range(4))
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
    study(days, outs, ins, rides, leave, games, around, GAMES)
