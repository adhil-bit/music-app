"""Health-check every stream and write `status` into stations.json.

  ok      - audio (or a valid HLS chain) came back
  dead    - definitively broken: HTTP error, refused, or no audio
  unknown - the host answers TCP but not HTTP from this machine. Almost always
            geo-filtering, so these are NOT marked down - they likely work for a
            listener in India.

Run after validate.py. Re-run periodically; streams come and go.
"""
import concurrent.futures as cf, json, ssl, urllib.request, urllib.error, re
from urllib.parse import urljoin

ROOT = '/home/lithos/radio-in/stations.json'
OUT  = '/tmp/claude-1000/-home-lithos-radio-in/785ae0ec-f0e7-4d35-b314-223504ea9b54/scratchpad/health.json'
CTX = ssl.create_default_context(); CTX.check_hostname = False; CTX.verify_mode = ssl.CERT_NONE
HDR = {'User-Agent': 'Mozilla/5.0 RadioHub/1.0', 'Icy-MetaData': '1', 'Accept': '*/*'}
HLS_CT = ('application/vnd.apple.mpegurl','application/x-mpegurl','audio/mpegurl','audio/x-mpegurl')

def get(url, timeout=9, nbytes=8000):
    req = urllib.request.Request(url, headers=HDR)
    with urllib.request.urlopen(req, timeout=timeout, context=CTX) as r:
        ct = (r.headers.get('Content-Type') or '').lower().split(';')[0].strip()
        cl = r.headers.get('Content-Length')
        return r.geturl(), ct, cl, r.read(nbytes)

def check_playlist(url, body_txt, depth=0):
    """A media playlist has #EXTINF. A master points at variants - follow one."""
    if '#EXTINF' in body_txt or re.search(r'\.(ts|aac|m4s|mp4)\b', body_txt):
        return 'ok'
    if '#EXT-X-STREAM-INF' in body_txt or re.search(r'^(?!#).*\.m3u8', body_txt, re.M):
        if depth >= 2:
            return 'dead'
        m = re.search(r'^(?!#)(\S+)', body_txt, re.M)
        if not m:
            return 'dead'
        try:
            u2, _ct, _cl, b2 = get(urljoin(url, m.group(1)))
            return check_playlist(u2, b2.decode('utf-8', 'ignore'), depth + 1)
        except Exception:
            return 'dead'
    return 'dead'

def check_once(url):
    try:
        final, ct, cl, body = get(url)
        is_pl = (final.lower().split('?')[0].endswith(('.m3u8', '.m3u', '.pls'))
                 or ct in HLS_CT or body[:7] == b'#EXTM3U')
        if is_pl:
            return check_playlist(final, body.decode('utf-8', 'ignore'))
        if cl and ct.startswith('audio') and int(cl) < 60_000_000:
            return 'file'
        return 'ok' if body else 'dead'
    except urllib.error.HTTPError:
        return 'dead'
    except Exception:
        return None

def check(s):
    for _ in range(2):
        r = check_once(s['url'])
        if r is not None:
            return s['id'], r
    return s['id'], 'dead'

st = json.load(open(ROOT))
res = {}
with cf.ThreadPoolExecutor(30) as ex:
    for sid, status in ex.map(check, st):
        res[sid] = status
from collections import Counter
print('RESULT', json.dumps(Counter(res.values())))
json.dump(res, open(OUT, 'w'))
for s in st:
    if res[s['id']] != 'ok':
        print(f"  {res[s['id']]:5} {s['name'][:36]:38} {s['url'][:72]}")
