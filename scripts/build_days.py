"""Every day of rides for Last Bike Standing's calendar and replays:  python3 -I scripts/build_days.py <month.csv>...

Writes app/data/days/<date>.bin, 5 bytes a ride, sorted by start:
  bits 0-10 start minute | 11-17 minutes ridden | 18-26 from | 27-35 to | 36 electric      (little endian)
Station numbers are positions in stations.json; 511 means it started or ended away from a San Francisco dock.
"""
import csv, json, os, sys
from multiprocessing import Pool

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "data")
IDX = {s["id"]: i for i, s in enumerate(json.load(open(os.path.join(OUT, "stations.json"))))}


def pack(path):
    days = {}
    with open(path, newline="") as fh:
        rd = csv.reader(fh); col = {c: i for i, c in enumerate(next(rd))}
        T, A, B, SI, EI = (col[c] for c in ("rideable_type", "started_at", "ended_at", "start_station_id", "end_station_id"))
        for r in rd:
            i, j = IDX.get(r[SI], 511), IDX.get(r[EI], 511)
            if i == j: continue
            a, b = r[A], r[B]
            m, n = int(a[11:13]) * 60 + int(a[14:16]), int(b[11:13]) * 60 + int(b[14:16])
            d = n - m + (1440 if b[:10] != a[:10] else 0)
            if 0 < d < 128: days.setdefault(a[:10], []).append(m | d << 11 | i << 18 | j << 27 | (r[T] == "electric_bike") << 36)
    os.makedirs(os.path.join(OUT, "days"), exist_ok=True); month = max(days, key=lambda d: len(days[d]))[:7]
    for d, v in days.items():
        if d[:7] == month:
            with open(os.path.join(OUT, "days", d + ".bin"), "wb") as f: f.write(b"".join(x.to_bytes(5, "little") for x in sorted(v, key=lambda x: x & 2047)))
    return month, sum(d[:7] == month for d in days), sum(map(len, days.values()))


if __name__ == "__main__":
    assert len(IDX) < 511
    with Pool(min(3, len(sys.argv) - 1)) as p:
        for x in p.imap_unordered(pack, sys.argv[1:]): print(*x)
