# Radio India — Telegram bot

**[@Rad_io_Bot](https://t.me/Rad_io_Bot)** — the same 728 stations as the website,
browsable inside Telegram.

## Flow

```
/start  →  🌐 Browse by language      →  category  →  station list  →  station card
        →  📡 On-Air FM & AM (66)
        →  🎲 Random
        →  ⭐ My favourites
```

1. **Languages** — all 18, with native script and station counts
   (Hindi हिन्दी 264, Tamil தமிழ் 189, Malayalam മലയാളം 64 …).
2. **Category** — per language: 🎙 Mainstream · 🇮🇳 All India Radio · 📍 Local FM ·
   💻 Web & Indie · ✈️ Overseas, plus 📡 On-Air FM & AM only. Empty categories are hidden.
3. **Station list** — 8 per page, ◀ ▶ paging, dial frequency shown inline.
4. **Station card** — frequency, category, languages, genres, state, bitrate,
   a ▶️ Open stream button, the website, ⭐ favourite, and the raw URL for VLC.

## Search

Send **any text** — no command needed. Matches name, language, genre, city,
category and frequency; multiple words narrow it down.

```
mirchi              → 12 stations
98.3                → 7 stations
malayalam devotional→ 2 stations
kerala              → stations from Kerala
```

## Commands

| Command | Does |
| --- | --- |
| `/start` | Home screen |
| `/languages` | Browse by language |
| `/fm` | On-air FM & AM channels only |
| `/search <text>` | Same as sending plain text |
| `/random` | A random station |
| `/favourites` | Stations you saved |
| `/help` | Usage and category legend |

## Running it

```bash
pip install requests
cd /home/lithos/radio-in
TELEGRAM_BOT_TOKEN=... python3 bot/bot.py
```

The token is read from `TELEGRAM_BOT_TOKEN` or from `bot/.env` (gitignored —
see `bot/.env.example`). Station data is read from `../stations.json`, so the bot
and the website always show the same catalogue.

Keep it running with systemd:

```ini
# /etc/systemd/system/radio-bot.service
[Unit]
Description=Radio India Telegram bot
After=network-online.target

[Service]
WorkingDirectory=/home/lithos/radio-in
ExecStart=/usr/bin/python3 /home/lithos/radio-in/bot/bot.py
Restart=always
RestartSec=5
User=lithos

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now radio-bot
journalctl -u radio-bot -f
```

## Notes

- Uses **long polling** (`getUpdates`) — no public URL or webhook needed, so it
  runs fine from a laptop. It does need to stay running; Vercel hosts the website
  only, not the bot.
- Favourites are stored per Telegram user in `bot/favourites.json`.
- **Inline mode is off** for this bot. To search from any chat by typing
  `@Rad_io_Bot mirchi`, enable it in @BotFather → `/setinline`. The bot already
  handles everything else without it.
- Live streams can't be sent as Telegram audio files (they never end), so the bot
  gives a **▶️ Open stream** link plus a copyable URL instead.
