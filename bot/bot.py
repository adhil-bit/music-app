#!/usr/bin/env python3
"""
RadioHub — Telegram bot.

Browse 728 live Indian radio stations by language, then by category and band,
or search the whole directory from a plain text message.

Run:  TELEGRAM_BOT_TOKEN=... python3 bot/bot.py
"""
import atexit
import fcntl
import html
import json
import logging
import socket
import ssl
import urllib.parse
import os
import random
import re
import sys
import time
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "stations.json"
FAVS = Path(__file__).resolve().parent / "favourites.json"

PAGE = 8            # stations per page
SITE = os.environ.get("RADIO_SITE", "https://radio-in-chi.vercel.app").rstrip("/")
SEARCH_CACHE = {}   # qid -> (query, [station indexes])


# --------------------------------------------------------------------------
# Config
# --------------------------------------------------------------------------
def load_token() -> str:
    tok = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    if not tok:
        env = Path(__file__).resolve().parent / ".env"
        if env.exists():
            for line in env.read_text().splitlines():
                line = line.strip()
                if line.startswith("TELEGRAM_BOT_TOKEN="):
                    tok = line.split("=", 1)[1].strip().strip("\"'")
    if not tok:
        sys.exit("Set TELEGRAM_BOT_TOKEN (env var or bot/.env)")
    return tok


TOKEN = load_token()
API = f"https://api.telegram.org/bot{TOKEN}"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-7s %(message)s",
    datefmt="%H:%M:%S",
    handlers=[logging.StreamHandler(sys.stdout)],
)
log = logging.getLogger("radio")


class RateLimit:
    """Telegram flood-limits a bot globally. Park requests until it lifts."""

    def __init__(self):
        self.until = 0.0

    def wait(self):
        left = self.until - time.time()
        if left > 0:
            log.warning("rate limited - sleeping %.0fs", left)
            time.sleep(min(left, 60))

    def hit(self, seconds):
        self.until = max(self.until, time.time() + seconds)
        log.warning("429 from Telegram - backing off %ss", seconds)


LIMIT = RateLimit()

LOCK_PATH = Path(__file__).resolve().parent / "bot.lock"
_lock_fh = None


def claim_single_instance():
    """Only one poller may hold the token, or Telegram 409s both of them."""
    global _lock_fh
    _lock_fh = open(LOCK_PATH, "w")
    try:
        fcntl.flock(_lock_fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit("another bot instance is already running (bot/bot.lock held)")
    _lock_fh.write(str(os.getpid()))
    _lock_fh.flush()
    atexit.register(lambda: LOCK_PATH.unlink(missing_ok=True))


# --------------------------------------------------------------------------
# Station data
# --------------------------------------------------------------------------
STATIONS = json.loads(DATA.read_text())

TIERS = [
    ("mainstream", "Mainstream", "🎙"),
    ("public",     "All India Radio", "🇮🇳"),
    ("local",      "Local FM", "📍"),
    ("web",        "Web & Indie", "💻"),
    ("overseas",   "Overseas", "✈️"),
]
TIER_LABEL = {t: (lab, ico) for t, lab, ico in TIERS}
BANDS = [("", "All bands"), ("onair", "FM & AM"), ("FM", "FM"), ("AM", "AM / MW"), ("Web", "Online only")]

# A mood maps to stations whose format fits it. Live radio gives us no song-level
# data, so this picks the right *station*, not the right song.
MOODS = [
 ("motivation", "🔥", "Motivation",
  "High-energy hits, pop and rock",
  r"\b(hits|top ?40|chartbusters|pop|dance|dj|remix|edm|club|rock|metal|energy|masti|dhamaal|workout)\b",
  ["Pop & Hits", "Rock & Indie"]),
 ("sad", "😔", "Sad & Soulful",
  "Ghazals, sufi and slow melodies",
  r"\b(ghazal|sufi|sad|dard|soulful|unplugged|slow|melody|qawwali|jagjit|mehdi|talat)\b",
  ["Ghazal & Sufi", "Retro & Oldies"]),
 ("devotional", "🙏", "Devotional",
  "Bhajan, kirtan, gurbani, qawwali and prayer",
  r"\b(bhakti|devotional|bhajan|kirtan|spiritual|temple|krishna|shiva|hanuman|mantra|gurbani|"
  r"sikh|jain|christian|gospel|islamic|quran|naat|ayyappa|dharma|vedic|shloka|aarti|katha|"
  r"guru|sai|durga|ganesh|ram|balaji|venkatesh)\b",
  ["Devotional"]),
 ("romantic", "❤️", "Romantic",
  "Love songs, old and new",
  r"\b(love|romantic|romance|ishq|pyaar|pyar|dil|mohabbat)\b", []),
 ("party", "🎉", "Party & Dance",
  "Remixes, DJ sets and the dancefloor",
  r"\b(dj|remix|dance|club|edm|party|mashup|masti|bhangra|dhol|garba|dandiya)\b", ["Pop & Hits"]),
 ("chill", "🌙", "Chill & Sleep",
  "Lounge, instrumental and easy listening",
  r"\b(chill|lounge|jazz|blues|smooth|relax|meditat|sleep|instrumental|soft|acoustic|flute|"
  r"sitar|veena|santoor)\b",
  ["Chill & Lounge"]),
 ("retro", "📻", "Retro & Nostalgia",
  "Golden-era film music",
  r"\b(retro|oldies|old is gold|golden|nostalgi|vintage|90s|80s|70s|60s|yesteryear|purane|"
  r"sadabahar|evergreen|rafi|lata|kishore|mukesh|asha|hemant|geeta)\b",
  ["Retro & Oldies"]),
 ("classical", "🎻", "Classical",
  "Carnatic, Hindustani and raga",
  r"\b(classical|carnatic|hindustani|raga|raag|semi.?classical|sangeet|tabla|thyagaraja|raagam)\b",
  ["Classical"]),
 ("folk", "🪕", "Folk",
  "Regional and traditional music",
  r"\b(folk|lok geet|bihu|lavani|baul|village|traditional)\b", ["Folk"]),
 ("news", "📰", "News & Talk",
  "Bulletins and current affairs",
  r"\b(news|talk|samachar|current affairs|bulletin|akashvani news)\b", ["News & Talk"]),
 ("kids", "🧸", "Kids",
  "Rhymes and children\u2019s radio",
  r"\b(kids|children|nursery|rhymes|baby)\b", ["Kids & Family"]),
]
MOOD_BY_ID = {m[0]: m for m in MOODS}

# What someone might actually type. Checked before falling back to plain search.
MOOD_TRIGGERS = {
 "motivation": ["motivation", "motivate", "motivational", "energy", "energetic", "pump", "workout",
                "gym", "upbeat", "happy", "cheer", "josh", "positive", "feel good", "feelgood"],
 "sad": ["sad", "sadsong", "sad song", "sad songs", "low", "feeling low", "heartbreak", "broken",
         "breakup", "cry", "crying", "alone", "lonely", "dukh", "gham", "emotional", "dard", "ghazal"],
 "devotional": ["devotional", "bhakti", "bhajan", "god", "pray", "prayer", "temple", "spiritual",
                "aarti", "kirtan", "gurbani", "religious", "mantra", "puja", "pooja"],
 "romantic": ["romantic", "romance", "love", "love song", "love songs", "pyar", "pyaar", "ishq"],
 "party": ["party", "dance", "dj", "club", "dancing", "nightout", "night out"],
 "chill": ["chill", "relax", "relaxing", "calm", "sleep", "sleepy", "study", "focus", "peaceful",
           "soothing", "meditation"],
 "retro": ["retro", "old", "oldies", "old songs", "nostalgia", "nostalgic", "purane", "purane gaane",
           "90s", "80s", "golden", "classic songs"],
 "classical": ["classical", "carnatic", "hindustani", "raga", "raag"],
 "folk": ["folk", "traditional"],
 "news": ["news", "headlines", "current affairs"],
 "kids": ["kids", "children", "rhymes", "nursery"],
}


def mood_match(text):
    """Return a mood id if the message reads like a mood request."""
    q = re.sub(r"[^a-z0-9\s]", " ", text.lower()).strip()
    q = re.sub(r"\s+", " ", q)
    if not q or len(q) > 40:
        return None
    # Strip filler so "play me some sad songs please" still lands.
    q = re.sub(r"\b(play|please|some|me|i|want|need|feeling|feel|am|is|song|songs|music|"
               r"radio|station|stations|the|a|of|for|mood|something)\b", " ", q)
    q = re.sub(r"\s+", " ", q).strip()
    if not q:
        return None
    for mid, words in MOOD_TRIGGERS.items():
        for w in words:
            if q == w or re.search(r"\b" + re.escape(w) + r"\b", q):
                return mid
    return None


def mood_stations(mid, lang=None):
    """Score stations against a mood; strongest fit first."""
    _, _, _, _, pat, genres = MOOD_BY_ID[mid]
    rx = re.compile(pat, re.I)
    out = []
    for st_ in STATIONS:
        if lang and lang not in langs_of(st_):
            continue
        hay = st_["name"] + " " + " ".join(st_["tags"]) + " " + " ".join(st_["genres"])
        score = len(rx.findall(hay)) * 3
        score += sum(4 for g in genres if g in st_["genres"])
        if not score:
            continue
        score += min(st_["clicks"], 200) / 100.0        # nudge popular ones up
        if st_["tier"] in ("mainstream", "public"):
            score += 1.5
        out.append((score, st_))
    out.sort(key=lambda p: (-p[0], p[1]["rank"]))
    return [x[1] for x in out]


# ---------------- Now playing (ICY metadata) ----------------
_np_cache = {}


def now_playing(url, timeout=3.0):
    """Read the ICY StreamTitle if the server publishes one. Many do not."""
    hit = _np_cache.get(url)
    if hit and time.time() - hit[0] < 25:
        return hit[1]
    title = None
    try:
        u = urllib.parse.urlparse(url)
        port = u.port or (443 if u.scheme == "https" else 80)
        path = (u.path or "/") + (("?" + u.query) if u.query else "")
        sock = socket.create_connection((u.hostname, port), timeout)
        if u.scheme == "https":
            sock = ssl.create_default_context().wrap_socket(sock, server_hostname=u.hostname)
        sock.settimeout(timeout)
        sock.sendall(f"GET {path} HTTP/1.0\r\nHost: {u.netloc}\r\n"
                     f"User-Agent: RadioHub/1.0\r\nIcy-MetaData: 1\r\n\r\n".encode())
        buf = b""
        while b"\r\n\r\n" not in buf and len(buf) < 8192:
            d = sock.recv(1024)
            if not d:
                break
            buf += d
        head, _, rest = buf.partition(b"\r\n\r\n")
        m = re.search(rb"icy-metaint:\s*(\d+)", head, re.I)
        if m:
            interval = int(m.group(1))
            while len(rest) < interval + 1:
                d = sock.recv(4096)
                if not d:
                    break
                rest += d
            if len(rest) > interval:
                mlen = rest[interval] * 16
                meta = rest[interval + 1:interval + 1 + mlen]
                while len(meta) < mlen:
                    d = sock.recv(4096)
                    if not d:
                        break
                    meta += d
                tm = re.search(rb"StreamTitle=\'([^\']*)\'", meta)
                if tm:
                    title = tm.group(1).decode("utf-8", "ignore").strip() or None
        sock.close()
    except Exception:
        title = None
    _np_cache[url] = (time.time(), title)
    return title

NATIVE = {
    "Hindi": "हिन्दी", "Tamil": "தமிழ்", "Malayalam": "മലയാളം", "Telugu": "తెలుగు",
    "Kannada": "ಕನ್ನಡ", "Punjabi": "ਪੰਜਾਬੀ", "Marathi": "मराठी", "Bengali": "বাংলা",
    "Gujarati": "ગુજરાતી", "Odia": "ଓଡ଼ିଆ", "Urdu": "اردو", "Assamese": "অসমীয়া",
    "Sanskrit": "संस्कृतम्", "Bhojpuri": "भोजपुरी", "Konkani": "कोंकणी",
    "Kashmiri": "کٲشُر", "Haryanvi": "हरियाणवी", "Nepali": "नेपाली", "Sindhi": "سنڌي",
}
OTHER = "Other"


def langs_of(s):
    return s["langs"] or [OTHER]


# Language list, most stations first, "Other" pinned last.
_c = Counter()
for _s in STATIONS:
    for _l in langs_of(_s):
        _c[_l] += 1
LANGS = [l for l, _ in sorted(_c.items(), key=lambda kv: (-kv[1], kv[0])) if l != OTHER]
if OTHER in _c:
    LANGS.append(OTHER)
LANG_COUNT = dict(_c)

# Search index
for i, s in enumerate(STATIONS):
    s["i"] = i
    s["_hay"] = " ".join([
        s["name"], *(s["langs"] or []), s["state"], *(s["genres"] or []),
        *(s["tags"] or []), s.get("brand", ""), s["country"],
        TIER_LABEL[s["tier"]][0], s.get("freq", ""),
        s.get("band", "") if s.get("freq") else "",
    ]).lower()


def in_band(s, b):
    if not b:
        return True
    return s["band"] != "Web" if b == "onair" else s["band"] == b


def select(li, ti, bi):
    """Stations for language index / tier index / band index (-1 = all)."""
    out = STATIONS
    if li >= 0:
        lang = LANGS[li]
        out = [s for s in out if lang in langs_of(s)]
    if ti >= 0:
        tier = TIERS[ti][0]
        out = [s for s in out if s["tier"] == tier]
    if bi > 0:
        band = BANDS[bi][0]
        out = [s for s in out if in_band(s, band)]
    return out


def search(q):
    terms = [t for t in re.split(r"\s+", q.lower().strip()) if t]
    if not terms:
        return []
    hits = [s for s in STATIONS if all(t in s["_hay"] for t in terms)]
    ql = q.lower().strip()
    # Exact-ish name matches first, then popularity.
    hits.sort(key=lambda s: (
        0 if s["name"].lower() == ql else 1 if s["name"].lower().startswith(ql) else
        2 if ql in s["name"].lower() else 3,
        s["rank"],
    ))
    return hits


# --------------------------------------------------------------------------
# Favourites
# --------------------------------------------------------------------------
def load_favs():
    try:
        return json.loads(FAVS.read_text())
    except Exception:
        return {}


def save_favs(d):
    try:
        FAVS.write_text(json.dumps(d))
    except Exception as e:
        print("favourites save failed:", e)


FAV = load_favs()


def is_fav(uid, idx):
    return str(idx) in FAV.get(str(uid), [])


def toggle_fav(uid, idx):
    k, v = str(uid), str(idx)
    lst = FAV.setdefault(k, [])
    if v in lst:
        lst.remove(v)
        on = False
    else:
        lst.append(v)
        on = True
    save_favs(FAV)
    return on


# --------------------------------------------------------------------------
# Telegram helpers
# --------------------------------------------------------------------------
def call(method, **params):
    for attempt in range(3):
        LIMIT.wait()
        try:
            r = requests.post(f"{API}/{method}", json=params, timeout=40)
            d = r.json()
        except Exception as ex:
            log.error("%s: %s", method, ex)
            time.sleep(2)
            continue
        if d.get("ok"):
            return d
        desc = str(d.get("description", ""))
        if d.get("error_code") == 429:
            LIMIT.hit(int(d.get("parameters", {}).get("retry_after", 30)))
            continue
        if "not modified" not in desc:      # harmless: edit with identical content
            log.error("%s: %s", method, desc)
        return d
    return {"ok": False}


def e(t):
    return html.escape(str(t))


def send(chat, text, kb=None, preview=False):
    return call("sendMessage", chat_id=chat, text=text, parse_mode="HTML",
                reply_markup={"inline_keyboard": kb or []},
                link_preview_options={"is_disabled": not preview})


def edit(chat, mid, text, kb=None):
    return call("editMessageText", chat_id=chat, message_id=mid, text=text,
                parse_mode="HTML", reply_markup={"inline_keyboard": kb or []},
                link_preview_options={"is_disabled": True})


def btn(text, data):
    return {"text": text, "callback_data": data}


def url_btn(text, url):
    return {"text": text, "url": url}


def webapp_btn(text, url):
    """Opens a Mini App inside Telegram - private chats only."""
    return {"text": text, "web_app": {"url": url}}


def player_url(s):
    from urllib.parse import urlencode
    meta = " · ".join(x for x in [
        ", ".join(s["langs"][:2]), s["state"], TIER_LABEL[s["tier"]][0]] if x)
    q = {"u": s["url"], "n": s["name"], "m": meta}
    if s.get("freq"):
        q["f"], q["b"] = s["freq"], s["band"]
    if s.get("favicon"):
        q["l"] = s["favicon"]
    return f"{SITE}/tg?" + urlencode(q)   # cleanUrls serves tg.html at /tg


def site_url(s):
    """The full website, cued to this station. A real browser tab keeps playing
    when the phone backgrounds it - a Telegram Mini App webview does not."""
    from urllib.parse import quote
    return f"{SITE}/?station={quote(s['name'])}"


def rows(items, cols):
    return [items[i:i + cols] for i in range(0, len(items), cols)]


# --------------------------------------------------------------------------
# Screens
# --------------------------------------------------------------------------
HOME_TEXT = (
    "<b>📻 RadioHub</b>\n"
    f"<i>{len(STATIONS)} live stations · {len(LANGS)} languages</i>\n\n"
    "Tell me a mood — <code>sad</code>, <code>motivation</code>, <code>devotional</code>, "
    "<code>party</code> — and I will tune you straight in.\n"
    "Or type a station, city, genre or frequency like <code>98.3</code>."
)


def home_kb():
    onair = sum(1 for s in STATIONS if s["band"] != "Web")
    return [
        [btn("🎭  Play by mood", "moods")],
        [btn("🌐  Browse by language", "langs")],
        [btn(f"📡  On-Air FM & AM  ({onair})", "lst:-1:-1:1:0"),
         btn("🎲  Random", "rnd")],
        [btn("⭐  My favourites", "favs:0"), btn("❓  Help", "help")],
    ]


def langs_screen():
    txt = ("<b>🌐 Choose a language</b>\n"
           f"<i>{len(LANGS)} languages across {len(STATIONS)} stations</i>")
    items = [btn(f"All  ({len(STATIONS)})", "cat:-1")]
    for i, l in enumerate(LANGS):
        nat = NATIVE.get(l)
        label = f"{l} {nat}" if nat else l
        items.append(btn(f"{label}  ({LANG_COUNT[l]})", f"cat:{i}"))
    kb = rows(items, 2)
    kb.append([btn("⬅ Back", "home")])
    return txt, kb


def cat_screen(li):
    lang = "All languages" if li < 0 else LANGS[li]
    nat = NATIVE.get(lang, "")
    pool = select(li, -1, -1)
    tc = Counter(s["tier"] for s in pool)
    onair = sum(1 for s in pool if s["band"] != "Web")

    txt = (f"<b>{e(lang)}</b>{' ' + e(nat) if nat else ''}\n"
           f"<i>{len(pool)} stations</i>\n\nChoose a category:")
    kb = [[btn(f"📻  All  ({len(pool)})", f"lst:{li}:-1:0:0")]]
    for ti, (tid, lab, ico) in enumerate(TIERS):
        if tc.get(tid):
            kb.append([btn(f"{ico}  {lab}  ({tc[tid]})", f"lst:{li}:{ti}:0:0")])
    if onair:
        kb.append([btn(f"📡  On-Air FM & AM only  ({onair})", f"lst:{li}:-1:1:0")])
    kb.append([btn("⬅ Languages", "langs"), btn("🏠 Home", "home")])
    return txt, kb


def moods_screen():
    txt = ("<b>🎭 What are you in the mood for?</b>\n"
           "<i>Pick one, or just type how you feel — “feeling low”, “need energy”.</i>")
    kb, row = [], []
    for mid, ico, lab, _blurb, _pat, _g in MOODS:
        row.append(btn(f"{ico} {lab}", f"md:{mid}:0"))
        if len(row) == 2:
            kb.append(row); row = []
    if row:
        kb.append(row)
    kb.append([btn("⬅ Back", "home"), btn("🏠 Home", "home")])
    return txt, kb


def mood_screen(mid, page):
    _, ico, lab, blurb, _pat, _g = MOOD_BY_ID[mid]
    pool = mood_stations(mid)
    total = len(pool)
    if not total:
        return (f"{ico} <b>{e(lab)}</b>\n\nNothing matched that mood.",
                [[btn("🎭 Other moods", "moods"), btn("🏠 Home", "home")]])
    pages = max(1, (total + PAGE - 1) // PAGE)
    page = max(0, min(page, pages - 1))
    chunk = pool[page * PAGE:(page + 1) * PAGE]

    lines = [f"{ico} <b>{e(lab)}</b>", f"<i>{e(blurb)} · {total} stations · page {page + 1}/{pages}</i>", ""]
    kb = [[btn("🎲  Surprise me — play one now", f"mdr:{mid}")]]
    for n, st_ in enumerate(chunk, start=page * PAGE + 1):
        bits = [x for x in [", ".join(st_["langs"][:2]), st_["state"]] if x]
        lines.append(f"{n}. {TIER_LABEL[st_['tier']][1]} <b>{e(st_['name'])}</b>{dial(st_)}"
                     + (f"\n     <i>{e(' · '.join(bits))}</i>" if bits else ""))
        label = (f"{st_['freq']} " if st_.get("freq") else "") + st_["name"]
        kb.append([btn(f"▶ {label[:52]}", f"st:{st_['i']}:m:{mid}:{page}")])

    nav = []
    if page > 0:
        nav.append(btn("◀ Prev", f"md:{mid}:{page - 1}"))
    if pages > 1:
        nav.append(btn(f"{page + 1}/{pages}", "noop"))
    if page < pages - 1:
        nav.append(btn("Next ▶", f"md:{mid}:{page + 1}"))
    if nav:
        kb.append(nav)
    kb.append([btn("🎭 Moods", "moods"), btn("🏠 Home", "home")])
    return "\n".join(lines), kb


def dial(s):
    return f" · <code>{e(s['freq'])} {e(s['band'])}</code>" if s.get("freq") else ""


def list_screen(li, ti, bi, page):
    pool = select(li, ti, bi)
    pool.sort(key=lambda s: s["rank"])
    total = len(pool)
    pages = max(1, (total + PAGE - 1) // PAGE)
    page = max(0, min(page, pages - 1))
    chunk = pool[page * PAGE:(page + 1) * PAGE]

    lang = "All languages" if li < 0 else LANGS[li]
    parts = [lang]
    if ti >= 0:
        parts.append(TIERS[ti][1])
    if bi > 0:
        parts.append(BANDS[bi][1])
    head = " · ".join(parts)

    lines = [f"<b>{e(head)}</b>", f"<i>{total} stations · page {page + 1}/{pages}</i>", ""]
    kb = []
    for n, s in enumerate(chunk, start=page * PAGE + 1):
        tier_ico = TIER_LABEL[s["tier"]][1]
        bits = [x for x in [s["state"], f"{s['bitrate']}k" if s["bitrate"] else ""] if x]
        lines.append(f"{n}. {tier_ico} <b>{e(s['name'])}</b>{dial(s)}"
                     + (f"\n     <i>{e(' · '.join(bits))}</i>" if bits else ""))
        label = (f"{s['freq']} " if s.get("freq") else "") + s["name"]
        kb.append([btn(f"▶ {label[:52]}", f"st:{s['i']}:{li}:{ti}:{bi}:{page}")])

    nav = []
    if page > 0:
        nav.append(btn("◀ Prev", f"lst:{li}:{ti}:{bi}:{page - 1}"))
    if pages > 1:
        nav.append(btn(f"{page + 1}/{pages}", "noop"))
    if page < pages - 1:
        nav.append(btn("Next ▶", f"lst:{li}:{ti}:{bi}:{page + 1}"))
    if nav:
        kb.append(nav)
    kb.append([btn("⬅ Categories", f"cat:{li}"), btn("🏠 Home", "home")])
    return "\n".join(lines), kb


def station_screen(idx, uid, back):
    s = STATIONS[idx]
    tier_lab, tier_ico = TIER_LABEL[s["tier"]]
    L = [f"{tier_ico} <b>{e(s['name'])}</b>", ""]
    if s.get("freq"):
        L.append(f"📡 <b>{e(s['freq'])} {e(s['band'])}</b>")
    L.append(f"🏷 {e(tier_lab)}")
    if s["langs"]:
        L.append(f"🗣 {e(', '.join(s['langs']))}")
    if s["genres"]:
        L.append(f"🎵 {e(', '.join(s['genres']))}")
    if s["state"]:
        L.append(f"📍 {e(s['state'])}")
    q = " · ".join(x for x in [f"{s['bitrate']} kbps" if s["bitrate"] else "", s["codec"]] if x)
    if q:
        L.append(f"🎚 {e(q)}")
    np = now_playing(s["url"])
    if np:
        L.insert(1, f"🎵 <b>Now playing</b>\n<i>{e(np)}</i>\n")

    L.append("\n<i>▶️ Play here = inside Telegram. For audio that keeps going "
             "when you switch apps or lock the screen, use 🎧 Background play.</i>")
    if s["url"].startswith("http://"):
        L.append("⚠️ <i>Plain HTTP stream — may not play in the in-app player.</i>")

    fav = is_fav(uid, idx)
    kb = [
        [webapp_btn("▶️  Play here", player_url(s))],
        [url_btn("🎧  Background play (browser)", site_url(s))],
        [url_btn("🔗  Raw stream (VLC etc.)", s["url"])],
    ]
    if s["homepage"]:
        kb.append([url_btn("🌐  Station website", s["homepage"])])
    kb.append([btn("💔 Remove favourite" if fav else "⭐ Save to favourites",
                   f"fav:{idx}:{back}")])
    kb.append([btn("⬅ Back", back), btn("🏠 Home", "home")])
    return "\n".join(L), kb


def search_screen(qid, page):
    query, idxs = SEARCH_CACHE[qid]
    total = len(idxs)
    pages = max(1, (total + PAGE - 1) // PAGE)
    page = max(0, min(page, pages - 1))
    chunk = idxs[page * PAGE:(page + 1) * PAGE]

    lines = [f"🔎 <b>{e(query)}</b>",
             f"<i>{total} match{'' if total == 1 else 'es'} · page {page + 1}/{pages}</i>", ""]
    kb = []
    for n, i in enumerate(chunk, start=page * PAGE + 1):
        s = STATIONS[i]
        ico = TIER_LABEL[s["tier"]][1]
        bits = [x for x in [", ".join(s["langs"][:2]), s["state"]] if x]
        lines.append(f"{n}. {ico} <b>{e(s['name'])}</b>{dial(s)}"
                     + (f"\n     <i>{e(' · '.join(bits))}</i>" if bits else ""))
        label = (f"{s['freq']} " if s.get("freq") else "") + s["name"]
        kb.append([btn(f"▶ {label[:52]}", f"st:{i}:q:{qid}:{page}")])

    nav = []
    if page > 0:
        nav.append(btn("◀ Prev", f"q:{qid}:{page - 1}"))
    if pages > 1:
        nav.append(btn(f"{page + 1}/{pages}", "noop"))
    if page < pages - 1:
        nav.append(btn("Next ▶", f"q:{qid}:{page + 1}"))
    if nav:
        kb.append(nav)
    kb.append([btn("🏠 Home", "home")])
    return "\n".join(lines), kb


def favs_screen(uid, page):
    idxs = [int(x) for x in FAV.get(str(uid), []) if x.isdigit()]
    if not idxs:
        return ("⭐ <b>No favourites yet</b>\n\nOpen any station and tap "
                "<b>Save to favourites</b>.", [[btn("🏠 Home", "home")]])
    total = len(idxs)
    pages = max(1, (total + PAGE - 1) // PAGE)
    page = max(0, min(page, pages - 1))
    chunk = idxs[page * PAGE:(page + 1) * PAGE]
    lines = [f"⭐ <b>Your favourites</b>", f"<i>{total} saved · page {page + 1}/{pages}</i>", ""]
    kb = []
    for n, i in enumerate(chunk, start=page * PAGE + 1):
        s = STATIONS[i]
        lines.append(f"{n}. {TIER_LABEL[s['tier']][1]} <b>{e(s['name'])}</b>{dial(s)}")
        kb.append([btn(f"▶ {s['name'][:52]}", f"st:{i}:f:{page}:0")])
    nav = []
    if page > 0:
        nav.append(btn("◀ Prev", f"favs:{page - 1}"))
    if page < pages - 1:
        nav.append(btn("Next ▶", f"favs:{page + 1}"))
    if nav:
        kb.append(nav)
    kb.append([btn("🏠 Home", "home")])
    return "\n".join(lines), kb


HELP = (
    "<b>📻 RadioHub — help</b>\n\n"
    "<b>Moods</b> — tell me how you feel and I will tune in:\n"
    "  • <code>sad</code> · <code>feeling low</code> · <code>heartbreak</code>\n"
    "  • <code>motivation</code> · <code>need energy</code> · <code>workout</code>\n"
    "  • <code>devotional</code> · <code>bhajan</code> · <code>gurbani</code>\n"
    "  • <code>party</code> · <code>romantic</code> · <code>chill</code> · <code>retro</code>\n"
    "Moods pick the right <i>station</i> — live radio has no song-level control.\n\n"
    "<b>Search</b> — just send a message. Anything works:\n"
    "  • <code>mirchi</code> — station name\n"
    "  • <code>malayalam</code> — language\n"
    "  • <code>98.3</code> — frequency\n"
    "  • <code>kerala devotional</code> — several words narrow it down\n\n"
    "<b>Commands</b>\n"
    "/start — home screen\n"
    "/languages — browse by language\n"
    "/fm — on-air FM &amp; AM channels only\n"
    "/search &lt;text&gt; — same as sending text\n"
    "/random — a random station\n"
    "/favourites — stations you saved\n\n"
    "<b>Categories</b>\n"
    "🎙 Mainstream — Mirchi, Red FM, Big FM, Radio City\n"
    "🇮🇳 All India Radio — Akashvani, Vividh Bharati, FM Rainbow/Gold\n"
    "📍 Local FM — city and community radio\n"
    "💻 Web &amp; Indie — internet-only streams\n"
    "✈️ Overseas — Indian-language stations abroad\n\n"
    "<b>Playing</b>\n"
    "▶️ <b>Play here</b> — plays inside Telegram. Quickest, but phones stop "
    "webview audio once you leave Telegram.\n"
    "🎧 <b>Background play</b> — opens the site in your browser. This one keeps "
    "playing with the screen off and gives you lock-screen controls.\n"
    "🔗 <b>Raw stream</b> — the bare URL for VLC or any media player."
)


# --------------------------------------------------------------------------
# Routing
# --------------------------------------------------------------------------
def resolve_back(back_parts):
    """Rebuild the screen a station card should return to."""
    kind = back_parts[0]
    if kind == "q":
        qid, page = back_parts[1], int(back_parts[2])
        if qid in SEARCH_CACHE:
            return search_screen(qid, page), f"q:{qid}:{page}"
        return (HOME_TEXT, home_kb()), "home"
    if kind == "f":
        return None, f"favs:{back_parts[1]}"
    if kind == "m":
        mid, page = back_parts[1], int(back_parts[2])
        if mid in MOOD_BY_ID:
            return mood_screen(mid, page), f"md:{mid}:{page}"
        return (HOME_TEXT, home_kb()), "home"
    li, ti, bi, page = (int(x) for x in back_parts[:4])
    return list_screen(li, ti, bi, page), f"lst:{li}:{ti}:{bi}:{page}"


def do_search(chat, uid, query, mid=None):
    hits = search(query)
    if not hits:
        txt = (f"🔎 Nothing found for <b>{e(query)}</b>\n\n"
               "Try a shorter word, a language like <code>tamil</code>, "
               "or a frequency like <code>93.5</code>.")
        kb = [[btn("🌐 Browse by language", "langs"), btn("🏠 Home", "home")]]
    else:
        qid = str(abs(hash((query, len(hits)))) % 10_000_000)
        SEARCH_CACHE[qid] = (query, [s["i"] for s in hits])
        txt, kb = search_screen(qid, 0)
    (edit(chat, mid, txt, kb) if mid else send(chat, txt, kb))


def on_message(m):
    chat = m["chat"]["id"]
    uid = m.get("from", {}).get("id", chat)
    text = (m.get("text") or "").strip()
    if not text:
        return
    cmd = text.split()[0].lower().split("@")[0]
    arg = text[len(text.split()[0]):].strip()

    if cmd in ("/start", "/home"):
        send(chat, HOME_TEXT, home_kb())
    elif cmd in ("/help", "/about"):
        send(chat, HELP, [[btn("🏠 Home", "home")]])
    elif cmd in ("/languages", "/lang", "/language"):
        t, k = langs_screen()
        send(chat, t, k)
    elif cmd == "/fm":
        t, k = list_screen(-1, -1, 1, 0)
        send(chat, t, k)
    elif cmd in ("/favourites", "/favorites", "/favs"):
        t, k = favs_screen(uid, 0)
        send(chat, t, k)
    elif cmd in ("/mood", "/moods"):
        t, k = moods_screen()
        send(chat, t, k)
    elif cmd == "/random":
        s = random.choice(STATIONS)
        t, k = station_screen(s["i"], uid, "home")
        send(chat, t, k)
    elif cmd == "/search":
        if arg:
            do_search(chat, uid, arg)
        else:
            send(chat, "Send <code>/search mirchi</code> — or just type <code>mirchi</code>.")
    elif cmd.startswith("/"):
        send(chat, "Unknown command. /help lists them all.", [[btn("🏠 Home", "home")]])
    else:
        mid = mood_match(text)
        if mid:
            t, k = mood_screen(mid, 0)
            send(chat, t, k)
        else:
            do_search(chat, uid, text)


def on_callback(cq):
    data = cq.get("data", "")
    msg = cq.get("message") or {}
    chat = msg.get("chat", {}).get("id")
    mid = msg.get("message_id")
    uid = cq.get("from", {}).get("id", chat)
    call("answerCallbackQuery", callback_query_id=cq["id"])
    if not chat:
        return
    p = data.split(":")

    if data == "home":
        edit(chat, mid, HOME_TEXT, home_kb())
    elif data == "help":
        edit(chat, mid, HELP, [[btn("🏠 Home", "home")]])
    elif data == "langs":
        t, k = langs_screen()
        edit(chat, mid, t, k)
    elif data == "noop":
        pass
    elif data == "rnd":
        s = random.choice(STATIONS)
        t, k = station_screen(s["i"], uid, "home")
        edit(chat, mid, t, k)
    elif data == "moods":
        t, k = moods_screen()
        edit(chat, mid, t, k)
    elif p[0] == "md":
        t, k = mood_screen(p[1], int(p[2]))
        edit(chat, mid, t, k)
    elif p[0] == "mdr":
        pool = mood_stations(p[1])
        if pool:
            pick = random.choice(pool[:25])       # from the strongest fits
            t, k = station_screen(pick["i"], uid, f"md:{p[1]}:0")
            edit(chat, mid, t, k)
    elif p[0] == "cat":
        t, k = cat_screen(int(p[1]))
        edit(chat, mid, t, k)
    elif p[0] == "lst":
        t, k = list_screen(int(p[1]), int(p[2]), int(p[3]), int(p[4]))
        edit(chat, mid, t, k)
    elif p[0] == "q":
        if p[1] in SEARCH_CACHE:
            t, k = search_screen(p[1], int(p[2]))
            edit(chat, mid, t, k)
        else:
            edit(chat, mid, "That search expired — send it again.", [[btn("🏠 Home", "home")]])
    elif p[0] == "favs":
        t, k = favs_screen(uid, int(p[1]))
        edit(chat, mid, t, k)
    elif p[0] == "st":
        idx = int(p[1])
        _, back = resolve_back(p[2:])
        t, k = station_screen(idx, uid, back)
        edit(chat, mid, t, k)
    elif p[0] == "fav":
        idx = int(p[1])
        on = toggle_fav(uid, idx)
        call("answerCallbackQuery", callback_query_id=cq["id"],
             text="⭐ Saved" if on else "Removed from favourites")
        _, back = resolve_back(p[2:])
        t, k = station_screen(idx, uid, back)
        edit(chat, mid, t, k)


# --------------------------------------------------------------------------
# Long polling
# --------------------------------------------------------------------------
def set_commands():
    call("setMyCommands", commands=[
        {"command": "start", "description": "Home screen"},
        {"command": "languages", "description": "Browse stations by language"},
        {"command": "fm", "description": "On-air FM & AM channels"},
        {"command": "search", "description": "Search stations"},
        {"command": "mood", "description": "Play by mood - sad, motivation, devotional..."},
        {"command": "random", "description": "Play something random"},
        {"command": "favourites", "description": "Your saved stations"},
        {"command": "help", "description": "How to use the bot"},
    ])


def main():
    claim_single_instance()
    me = call("getMe").get("result", {})
    log.info("RadioHub bot - @%s | %d stations, %d languages",
             me.get("username"), len(STATIONS), len(LANGS))
    call("deleteWebhook", drop_pending_updates=False)
    set_commands()

    offset, backoff = None, 1
    while True:
        LIMIT.wait()
        try:
            r = requests.get(f"{API}/getUpdates",
                             params={"timeout": 25, "offset": offset,
                                     "allowed_updates": json.dumps(["message", "callback_query"])},
                             timeout=45).json()
        except requests.exceptions.ReadTimeout:
            continue                      # normal for a long poll, just re-issue it
        except Exception as ex:
            log.error("poll: %s", ex)
            time.sleep(backoff)
            backoff = min(backoff * 2, 60)
            continue

        if not r.get("ok"):
            code, desc = r.get("error_code"), r.get("description", "")
            if code == 429:
                LIMIT.hit(int(r.get("parameters", {}).get("retry_after", 30)))
            elif code == 409:
                # A previous poller has not timed out yet; it will drop shortly.
                log.warning("409 Conflict - waiting for the old poller to expire")
                time.sleep(5)
            else:
                log.error("poll: %s", desc)
                time.sleep(backoff)
                backoff = min(backoff * 2, 60)
            continue
        backoff = 1

        for u in r.get("result", []):
            offset = u["update_id"] + 1
            try:
                if "message" in u:
                    m = u["message"]
                    log.info("msg from %s: %r", m.get("from", {}).get("id"), (m.get("text") or "")[:40])
                    on_message(m)
                elif "callback_query" in u:
                    cq = u["callback_query"]
                    log.info("tap from %s: %s", cq.get("from", {}).get("id"), cq.get("data"))
                    on_callback(cq)
            except Exception:
                log.exception("handler failed")


if __name__ == "__main__":
    main()
