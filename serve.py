"""Serve the Bay Wheels pages and record live station snapshots.

    python3 serve.py            # http://127.0.0.1:8765

Every 60 s it saves the GBFS station status to data/live/YYYY-MM-DD.jsonl, so the
live map can replay the day. /api/history?date=YYYY-MM-DD&step=300 returns it.
"""
import datetime
import http.server
import json
import os
import ssl
import threading
import time
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.abspath(__file__))
LIVE = os.path.join(ROOT, "data", "live")
FEED = "https://gbfs.lyft.com/gbfs/2.3/bay/en/station_status.json"
TZ = ZoneInfo("America/Los_Angeles")
PORT = int(os.environ.get("PORT", "8765"))
os.makedirs(LIVE, exist_ok=True)
# python.org builds on macOS ship without root certificates; use the system bundle if present
CA = "/etc/ssl/cert.pem"
SSL = ssl.create_default_context(cafile=CA if os.path.exists(CA) else None)


def collect():
    last = None
    while True:
        try:
            with urllib.request.urlopen(FEED, timeout=20, context=SSL) as r:
                feed = json.load(r)
            ts = feed["last_updated"]
            if ts != last:
                last = ts
                snap = {"t": ts, "s": {
                    s["station_id"]: [s.get("num_bikes_available", 0), s.get("num_ebikes_available", 0),
                                      s.get("num_docks_available", 0)]
                    for s in feed["data"]["stations"]}}
                day = datetime.datetime.fromtimestamp(ts, TZ).date().isoformat()
                with open(os.path.join(LIVE, f"{day}.jsonl"), "a") as f:
                    f.write(json.dumps(snap, separators=(",", ":")) + "\n")
        except Exception as e:  # keep collecting through network blips
            print("collector:", e, flush=True)
        time.sleep(60)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path != "/api/history":
            return super().do_GET()
        q = urllib.parse.parse_qs(u.query)
        day = q.get("date", [datetime.datetime.now(TZ).date().isoformat()])[0]
        step = int(q.get("step", ["300"])[0])
        path = os.path.join(LIVE, os.path.basename(day) + ".jsonl")
        out, nxt = [], 0
        if os.path.exists(path):
            with open(path) as f:
                for line in f:
                    snap = json.loads(line)
                    if snap["t"] >= nxt:
                        out.append(snap)
                        nxt = snap["t"] + step
        body = json.dumps({"date": day, "snapshots": out}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    threading.Thread(target=collect, daemon=True).start()
    print(f"Bay Wheels: http://127.0.0.1:{PORT}/", flush=True)
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
