# Radio India

Live Indian radio in the browser — **728 stations**, browsable by **language**, by
**category**, and by **FM/AM dial frequency**.

Live: <https://radio-in-chi.vercel.app>
Telegram: **[@Rad_io_Bot](https://t.me/Rad_io_Bot)** — see [bot/README.md](bot/README.md)

## How stations are organised

**Language** is the primary axis (top rail): Hindi, Tamil, Malayalam, Punjabi,
English, Telugu, Kannada, Urdu, Bengali, Marathi, Odia, Bhojpuri, Sanskrit,
Assamese, Haryanvi, Kashmiri, Konkani, plus *Other* for untagged streams.

**Category** — how the station broadcasts:

| Category | What it means |
| --- | --- |
| Mainstream | National commercial networks — Mirchi, Red FM, Big FM, Radio City, Fever |
| All India Radio | Public broadcaster — Akashvani, Vividh Bharati, FM Rainbow, FM Gold |
| Local FM | City FM channels and community radio |
| Web & Indie | Internet-only and independent streams |
| Overseas | Indian-language stations broadcasting from abroad |

**Band** — the dial field: `FM & AM` (66 real on-air channels), `FM`, `AM / MW`,
or `Online only`. Stations with a real frequency show a tuner badge (`98.3 FM`,
`1188 AM`) and lead the page under *On-Air FM & AM Channels*.

## Features

Search across name, city, genre and frequency · favourites and recents
(localStorage) · genre / state / sort filters (incl. sort up the dial) ·
sharable `?station=…` deep links · sleep timer · lock-screen controls
(Media Session) · HLS playback · light & dark themes · keyboard shortcuts
(`space` play, `n`/`p` next/prev, `f` favourite, `m` mute, `/` search, `↑`/`↓` volume).

## Local development

```bash
npm run dev          # python3 -m http.server 8791
```

No build step — it is plain HTML, CSS and JS. `stations.js` is a prebuilt
`window.STATIONS` array, so the page also works opened straight from disk.

## Rebuilding the station data

`data/` holds raw Radio Browser API responses (gitignored). To refresh:

```bash
# re-fetch, then:
npm run data        # python3 build.py && python3 freq.py
```

- `build.py` — merges the raw feeds, drops dead/duplicate streams, normalises
  language and state, assigns genres and the category tier.
- `freq.py` — extracts the FM/AM dial frequency and band.

## Deploying

```bash
npx vercel deploy --prod
```

Static; `vercel.json` sets caching and security headers, no build command.

## Telegram bot

`bot/bot.py` serves the same catalogue inside Telegram — language list, category
drill-down and free-text search. It reads `stations.json` directly, so both stay
in sync. Full details in [bot/README.md](bot/README.md).

```bash
TELEGRAM_BOT_TOKEN=... python3 bot/bot.py
```

## Notes

- **145 stations stream over plain `http://`.** Browsers block those on an HTTPS
  page, so they are hidden by default on the deployed site — the *Show 145
  HTTP-only* chip reveals them (they play on `http://localhost`).
- Streams come and go. A station that fails shows `OFFLINE` in the player rather
  than failing silently.
- Station metadata is from the community-run
  [Radio Browser](https://www.radio-browser.info) directory. Streams are owned
  and operated by their respective broadcasters; this site only links to them.
