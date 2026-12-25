"""3D city data for Last Bike Standing: python3 -I scripts/build_city3d.py
app/data/ground.json  ground height in metres on a grid (AWS Terrain Tiles)
app/data/towers.json  footprints and heights of San Francisco's taller buildings (OpenStreetMap, ODbL)
"""
import json, math, os, struct, subprocess, urllib.parse, zlib
from concurrent.futures import ThreadPoolExecutor

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "data")
W, S_, E, N = -122.530, 37.695, -122.345, 37.845
NX, NY, Z = 186, 190, 13
get = lambda u: subprocess.run(["curl", "-sSfL", "-m", "40", "--retry", "2", u], check=True, capture_output=True).stdout


def png(b):
    i, idat = 8, b""
    while i < len(b):
        n, t = struct.unpack(">I4s", b[i:i + 8])
        if t == b"IHDR":
            w, h, depth, kind = struct.unpack(">IIBB", b[i + 8:i + 18])
        if t == b"IDAT":
            idat += b[i + 8:i + 8 + n]
        i += n + 12
    assert depth == 8 and kind in (2, 6)
    c = 3 if kind == 2 else 4
    d, prev, rows, p = zlib.decompress(idat), bytearray(w * c), [], 0
    for _ in range(h):
        f, r = d[p], bytearray(d[p + 1:p + 1 + w * c]); p += 1 + w * c
        for x in range(w * c):
            a, u, q = r[x - c] if x >= c else 0, prev[x], prev[x - c] if x >= c else 0
            if f == 1: v = a
            elif f == 2: v = u
            elif f == 3: v = (a + u) // 2
            elif f == 4:
                k = a + u - q; pa, pb, pc = abs(k - a), abs(k - u), abs(k - q)
                v = a if pa <= pb and pa <= pc else u if pb <= pc else q
            else: v = 0
            r[x] = (r[x] + v) & 255
        rows.append(r); prev = r
    return lambda x, y: rows[y][x * c] * 256 + rows[y][x * c + 1] + rows[y][x * c + 2] / 256 - 32768


def px(lon, lat):
    n = 256 * 2 ** Z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n


def ground():
    x0, y0 = px(W, N); x1, y1 = px(E, S_)
    keys = [(x, y) for x in range(int(x0) // 256, int(x1) // 256 + 1) for y in range(int(y0) // 256, int(y1) // 256 + 1)]
    with ThreadPoolExecutor(8) as ex:
        tiles = dict(zip(keys, ex.map(lambda k: png(get("https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png" % (Z, *k))), keys)))
    z = []
    for j in range(NY):
        for i in range(NX):
            x, y = px(W + (E - W) * i / (NX - 1), S_ + (N - S_) * j / (NY - 1))
            z.append(max(0, round(tiles[int(x) // 256, int(y) // 256](int(x) % 256, int(y) % 256))))
    json.dump(dict(w=W, s=S_, e=E, n=N, nx=NX, ny=NY, z=z), open(os.path.join(OUT, "ground.json"), "w"), separators=(",", ":"))
    print("ground", len(z), "max", max(z))


def simplify(p, tol):
    if len(p) < 3: return p
    (ax, ay), (bx, by) = p[0], p[-1]; L = math.hypot(bx - ax, by - ay) or 1e-9
    far, k = max(((abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / L if L > 1e-8 else math.hypot(x - ax, y - ay)), i) for i, (x, y) in enumerate(p[1:-1], 1))
    return [p[0], p[-1]] if far < tol else simplify(p[:k + 1], tol)[:-1] + simplify(p[k:], tol)


def towers():
    q = '[out:json][timeout:50];(way["building"]["height"](%f,%f,%f,%f);way["building:part"]["height"](%f,%f,%f,%f););out tags geom qt;' % ((37.70, -122.52, 37.835, -122.35) * 2)
    raw = subprocess.run(["curl", "-sSfL", "-m", "55", "-A", "fogline-build", "--data-urlencode", "data=" + q, "https://overpass-api.de/api/interpreter"], check=True, capture_output=True).stdout
    out = []
    for w in json.loads(raw)["elements"]:
        try: t = w["tags"]; h = float(t["height"].replace("m", "").strip()); low = float(t.get("min_height", "0").replace("m", "").strip())
        except ValueError: continue
        pts = [(p["lon"], p["lat"]) for p in w["geometry"]]
        if h < 24 or len(pts) < 4 or low > 60 and "building:part" not in t: continue
        k = len(pts) // 2
        ring = simplify(pts[:k + 1], 2.5e-5)[:-1] + simplify(pts[k:], 2.5e-5)
        if len(ring) >= 4: out.append([round(h), round(low), [[round(x, 5), round(y, 5)] for x, y in ring], t.get("name", "")])
    top = sorted(out, reverse=True)[:4]
    json.dump([o[:3] for o in out], open(os.path.join(OUT, "towers.json"), "w"), separators=(",", ":"))
    print("towers", len(out), [(o[0], o[3]) for o in top], "KB", os.path.getsize(os.path.join(OUT, "towers.json")) // 1024)


import sys
if "--towers" not in sys.argv: ground()
towers()
