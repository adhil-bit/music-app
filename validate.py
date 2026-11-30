#!/usr/bin/env python3
"""Drop catalogue entries that are not live streams.

A live stream is endless, so the server sends no Content-Length. An entry that
returns a finite audio file is a mis-filed jingle or promo, not a station — it
plays a few seconds and stops, which reads to a listener as "the site is broken".
Run after build.py / freq.py.
"""
import concurrent.futures as cf
import json
import ssl
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def is_static_file(station):
    url = station["url"]
    if url.lower().split("?")[0].endswith((".m3u8", ".pls", ".m3u")):
        return False                     # playlists are small files by design
    try:
        req = urllib.request.Request(url, method="HEAD",
                                     headers={"User-Agent": "RadioHub/1.0"})
        with urllib.request.urlopen(req, timeout=8, context=CTX) as r:
            length = r.headers.get("Content-Length")
            ctype = (r.headers.get("Content-Type") or "").lower()
            return bool(length and ctype.startswith("audio") and int(length) < 60_000_000)
    except Exception:
        return False                     # unreachable now != not a stream


def main():
    stations = json.loads((ROOT / "stations.json").read_text())
    with cf.ThreadPoolExecutor(24) as ex:
        flags = list(ex.map(is_static_file, stations))

    bad = [s for s, f in zip(stations, flags) if f]
    keep = [s for s, f in zip(stations, flags) if not f]
    for i, s in enumerate(keep):
        s["rank"] = i + 1

    for s in bad:
        print(f"  dropped (static file): {s['name']} -> {s['url']}")
    print(f"{len(stations)} -> {len(keep)} stations")

    if bad:
        (ROOT / "stations.json").write_text(
            json.dumps(keep, ensure_ascii=False, separators=(",", ":")))
        (ROOT / "stations.js").write_text(
            "window.STATIONS=" + json.dumps(keep, ensure_ascii=False, separators=(",", ":")) + ";")
    return 0


if __name__ == "__main__":
    sys.exit(main())
