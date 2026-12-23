"""Monthly shared-mobility trips in San Francisco, by operator and vehicle type.

    python3 scripts/fetch_sf_monthly.py

Source: SFMTA Shared Mobility Trips dashboard, https://www.sfmta.com/reports/shared-mobility-trips
Writes data/sf-monthly-trips.csv: month (YYYY-MM), operator, vehicle, trips.
"""
import csv, datetime, io, os, ssl, urllib.request

URL = "https://transtat.sfmta.com/t/public/views/EMSTrips/SharedMobilityTotalTripsTable.csv"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "sf-monthly-trips.csv")
CA = "/etc/ssl/cert.pem"  # python.org builds on macOS ship without root certificates
ctx = ssl.create_default_context(cafile=CA if os.path.exists(CA) else None)

with urllib.request.urlopen(URL, timeout=60, context=ctx) as r:
    text = r.read().decode("utf-8-sig")

rows = []
for r in csv.DictReader(io.StringIO(text)):
    month = datetime.datetime.strptime(r["Month of TRIP_START_DATE"], "%B %Y").strftime("%Y-%m")
    rows.append((month, r["Provider Name"], r["Mode"], int(r["Number of Records"].replace(",", ""))))
rows.sort()
if not rows or len({x[:3] for x in rows}) != len(rows):
    raise SystemExit("unexpected source data: empty, or duplicate month/operator/vehicle rows")

with open(OUT, "w", newline="") as f:
    w = csv.writer(f, lineterminator="\n")
    w.writerow(["month", "operator", "vehicle", "trips"])
    w.writerows(rows)
print(f"{len(rows)} rows, {rows[0][0]} to {rows[-1][0]} -> data/sf-monthly-trips.csv")
