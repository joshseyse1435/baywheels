"""Daily ride stats from Lyft monthly trip CSVs, joined with SF weather (Open-Meteo archive).

    python3 scripts/daily_trends.py 202610-baywheels-tripdata.csv 202611-baywheels-tripdata.csv

Writes data/daily.json: one record per day with rides, e-bike/member share, median minutes,
rain, max temp, morning/evening peak counts and rides per hour.
"""
import collections, csv, datetime, json, os, ssl, statistics, sys, urllib.request

files = sys.argv[1:]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "daily.json")
day = collections.defaultdict(collections.Counter)
hourly = collections.defaultdict(lambda: [0] * 24)
dur = collections.defaultdict(list)
for f in files:
    for r in csv.DictReader(open(f)):
        d = r["started_at"][:10]
        c = day[d]
        c["n"] += 1
        c["e"] += r["rideable_type"] == "electric_bike"
        c["m"] += r["member_casual"] == "member"
        c["dockless"] += not r["start_station_id"]
        hourly[d][int(r["started_at"][11:13])] += 1
        m = (datetime.datetime.fromisoformat(r["ended_at"]) - datetime.datetime.fromisoformat(r["started_at"])).total_seconds() / 60
        if 0 < m < 180:
            dur[d].append(m)

days = sorted(day)
ca = "/etc/ssl/cert.pem"
ctx = ssl.create_default_context(cafile=ca if os.path.exists(ca) else None)
url = ("https://archive-api.open-meteo.com/v1/archive?latitude=37.775&longitude=-122.419"
       f"&start_date={days[0]}&end_date={days[-1]}&daily=precipitation_sum,precipitation_hours,temperature_2m_max"
       "&timezone=America%2FLos_Angeles")
W = json.load(urllib.request.urlopen(url, context=ctx))["daily"]
wx = dict(zip(W["time"], zip(W["precipitation_sum"], W["precipitation_hours"], W["temperature_2m_max"])))

rows = []
for d in days:
    c = day[d]
    rain, rain_h, tmax = wx.get(d, (None, None, None))
    rows.append(dict(date=d, dow=datetime.date.fromisoformat(d).strftime("%a"), rides=c["n"],
                     ebike=round(c["e"] / c["n"], 3), member=round(c["m"] / c["n"], 3),
                     dockless=round(c["dockless"] / c["n"], 3), median_min=round(statistics.median(dur[d]), 1),
                     rain_mm=rain, rain_hours=rain_h, tmax_c=tmax,
                     am_peak=sum(hourly[d][7:10]), pm_peak=sum(hourly[d][16:19]), hourly=hourly[d]))
json.dump(rows, open(out, "w"), indent=0)
print(f"{len(rows)} days -> {out}")
