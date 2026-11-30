// Music catalogue: find new songs on Indian label YouTube channels, confirm
// them on iTunes (clean names, cover art, real release date, 30s preview),
// and store them with the YouTube upload as the full-length source.
//
// Labels re-upload old hits constantly (8K remasters, jukeboxes, shorts), so a
// video's upload date says nothing about the song's age. iTunes' release date
// is what decides whether a song is "new".
import { sql } from './_db.js';

// Channel ids resolved from each channel's canonical URL. Language is the
// channel's main language, used when iTunes' genre does not say.
export const LABELS = [
  { id: 'UCq-Fj5jknLsUf-MWSy4_brA', name: 'T-Series',           lang: 'Hindi' },
  { id: 'UCFFbwnve3yF62-tVXkTyHqg', name: 'Zee Music Company',  lang: 'Hindi' },
  { id: 'UC_A7K2dXFsTMAciGmnNxy-Q', name: 'Saregama Music',     lang: 'Hindi' },
  { id: 'UCJrDMFOdv1I2k8n9oK_V21w', name: 'Tips Official',      lang: 'Hindi' },
  { id: 'UC56gTxNs4f9xZ7Pa2i5xNzg', name: 'Sony Music India',   lang: 'Hindi' },
  { id: 'UCLbdVvreihwZRL6kwuEUYsA', name: 'Think Music',        lang: 'Tamil' },
  { id: 'UCzee67JnEcuvjErRyWP3GpQ', name: 'Saregama Tamil',     lang: 'Tamil' },
  { id: 'UCAEv0ANkT221wXsTnxFnBsQ', name: 'T-Series Tamil',     lang: 'Tamil' },
  { id: 'UCNApqoVYJbYSrni4YsbXzyQ', name: 'Aditya Music',       lang: 'Telugu' },
  { id: 'UCnJjcn5FrgrOEp5_N45ZLEQ', name: 'T-Series Telugu',    lang: 'Telugu' },
  { id: 'UCWqyzn3cDkRDh3kRGWrIQwA', name: 'Mango Music',        lang: 'Telugu' },
  { id: 'UChRi1dpwnsZcIo1LSwzY0Iw', name: 'Muzik247',           lang: 'Malayalam' },
  { id: 'UCoRF8GByEjmM_yHwUGIDGyQ', name: 'Saregama Malayalam', lang: 'Malayalam' },
  { id: 'UCyx6Udkt-zEqwEaoq-uWubQ', name: 'Manorama Music',     lang: 'Malayalam' },
  { id: 'UCq6f9bBWaWTHl0FhH167RgA', name: 'Goodwill Entertainments', lang: 'Malayalam' },
  { id: 'UCOsyDsO5tIt-VZ1iwjdQmew', name: 'Speed Records',      lang: 'Punjabi' },
  { id: 'UCxQRUQmsAHA5GMAI4nddx_w', name: 'White Hill Music',   lang: 'Punjabi' },
  { id: 'UCSdWkYk9pk3DHTXbof_R7XQ', name: 'Saregama Punjabi',   lang: 'Punjabi' },
  { id: 'UCLtCejNl8eAg4PO_9lf2TIg', name: 'Anand Audio',        lang: 'Kannada' },
  { id: 'UCRh-4WUJx8M86gUYL2pyKSQ', name: 'Saregama Bengali',   lang: 'Bengali' },
  { id: 'UCe7UKRSJM6ITMfXX-CbET0w', name: 'Everest Marathi',    lang: 'Marathi' },
  { id: 'UCf40kH47yvowumzzK9LVKKg', name: 'Zee Music Marathi',  lang: 'Marathi' },
];

// iTunes genre -> station language name. Anything else falls back to the channel.
const GENRE_LANG = {
  bollywood: 'Hindi', tamil: 'Tamil', telugu: 'Telugu', malayalam: 'Malayalam',
  kannada: 'Kannada', punjabi: 'Punjabi', bengali: 'Bengali', marathi: 'Marathi',
  bhojpuri: 'Bhojpuri', gujarati: 'Gujarati', odia: 'Odia', assamese: 'Assamese',
};

/* ---------------- YouTube feeds ---------------- */

const unxml = s => String(s || '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&amp;/g, '&');
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`)); return m ? unxml(m[1]) : ''; };

/** Latest ~15 uploads of a channel. The public RSS feed needs no API key or quota. */
export async function fetchFeed(label) {
  const r = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${label.id}`,
                        { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`${label.name}: feed HTTP ${r.status}`);
  const xml = await r.text();
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    id: tag(e, 'yt:videoId'),
    title: tag(e, 'title').trim(),
    description: tag(e, 'media:description'),
    published: tag(e, 'published'),
    short: /href="https:\/\/www\.youtube\.com\/shorts\//.test(e),
    label,
  })).filter(v => v.id && v.title);
}

/* ---------------- Classifying an upload ---------------- */

// Checked against every "|" segment. Order matters only for the reason we log.
const SKIP = [
  [/\b(jukebox|full album|non ?stop|mashup|medley|collection)\b/i, 'compilation'],
  [/\b(songs|gaane|gane|geet|hits|old is gold|evergreen|sadabahar|special)\b/i, 'compilation'],
  [/\bdialogues?\b/i, 'dialogue'],
  [/\b(teaser|trailer|glimpse|promo|first look|motion poster|announcement|update|updates|theatres|theaters|in cinemas)\b/i, 'promo'],
  [/🔴|^\s*live\s*(:|$)|\blive (stream|concert|performance)\b/i, 'live'],
  [/\b(making|behind the scenes|bts|interview|reaction|press meet|media meet|launch|celebration|event|scene|comedy|full movie|episode|birthday|in my words|story behind|podcast|explained|review|showw?)\b/i, 'not a song'],
  [/\b(8k|4k|remaster(ed)?)\b/i, 're-upload'],
  [/\b(remix|lo-?fi|jhankar|slowed|reverb|flip|mix|vocals only|instrumental|karaoke|8d|unplugged|reprise|cover|recreated|eclipsa|dolby|atmos|spatial)\b/i, 'version'],
];
// Markers that say what kind of upload a song video is. Stripped from the name.
const KIND = [
  [/\blyric(al)?s?\b/i, 'lyrical'],
  [/\baudio\b/i, 'audio'],
  [/\b(video|full song)\b/i, 'video'],
];
const MARKERS = /\s*[-–—(]*\s*\b(official\s+)?(full\s+)?(lyrical|lyric|lyrics|video|audio|music|full|romantic|title|devotional)?\s*(video\s+song|audio\s+song|lyrical\s+song|lyrical\s+video|lyric\s+video|lyrical\s+audio|music\s+video|full\s+video|full\s+song|video|audio|song|lyrical|lyrics|track)\s*\)?\s*$/i;

/** Pull "Label: value" credits out of a description ("Singer(s): A, B", "Movie - X"). */
function credit(desc, names) {
  const re = new RegExp(`^\\s*(?:${names})\\s*[:\\-–]+\\s*(.+)$`, 'im');
  const m = desc.match(re);
  return m ? m[1].replace(/https?:\/\/\S+/g, '').trim().slice(0, 200) : '';
}
const splitPeople = s => s.split(/\s*(?:,|&|\band\b|\/)\s*/i).map(x => x.trim()).filter(x => x.length > 1);
const latin = s => /[A-Za-z]/.test(s) && !/[ऀ-෿਀-૿]/.test(s);

/**
 * Decide whether an upload is a single song, and if so what to search for.
 * Returns { skip: reason } or { song, film, singers[], kind }.
 * Precision beats recall: a wrong match puts a 1-hour jukebox behind a song
 * card, a missed song just shows up from the next upload or the chart.
 */
export function classify(v) {
  if (v.short) return { skip: 'short' };
  const title = v.title.replace(/\s+/g, ' ');
  const segs = title.split(/\s*[|│]+\s*/).filter(Boolean);
  if (segs.length < 2 && !/\s[-–—:]\s?|\(/.test(title)) return { skip: 'unstructured' };
  if ((title.match(/#/g) || []).length >= 2) return { skip: 'hashtags' };
  for (const s of segs) for (const [re, why] of SKIP) if (re.test(s)) return { skip: why };

  const d = v.description || '';
  let song = credit(d, 'song name|song title|song|track');
  let film = credit(d, 'movie|film|album|series');
  const filmCredited = !!film;           // from the credits, not guessed from the title
  const singers = splitPeople(credit(d, 'singer\\(s\\)|singers?|vocals?|sung by|artist\\(s\\)|artists?'));

  if (!song) {
    const q = d.match(/presenting[^"“”\n]{0,60}?["“]([^"”\n]{2,60})["”]/i);
    if (q) song = q[1];
  }
  // Title head: "Song - Lyrical Video", "Film: Song (Full Video)", "SONG (Lyrical Video): Artist",
  // "Full Video: Song - Film"
  let head = segs[0];
  const m0 = head.match(/^(?:full\s+)?(?:video|lyrical|audio)(?:\s+song)?\s*:\s*(.+?)\s+[-–—]\s+(.+)$/i);
  const m1 = !m0 && head.match(/^(.+?)\s*\((?:[^)]*(?:video|lyrical|audio|song)[^)]*)\)\s*:\s*(.+)$/i);
  const m2 = !m0 && !m1 && head.match(/^([^:]{2,40}):\s*(.+)$/);
  if (m0) { head = m0[1]; film = film || m0[2]; }
  else if (m1) { head = m1[1]; if (!singers.length) singers.push(...splitPeople(m1[2])); }
  else if (m2) { head = m2[2]; film = film || m2[1]; }
  const fromTitle = head.replace(/\s*\([^)]*\)\s*$/, '').replace(MARKERS, '').replace(/\s*[-–—]\s*$/, '').trim();
  if (!song || !latin(song)) song = fromTitle;
  song = song.replace(/\s*\((?:from|happy|sad|male|female|version)[^)]*\)\s*$/i, '').replace(MARKERS, '').trim();
  if (!song || song.length < 2 || !latin(song)) return { skip: 'no song name' };
  if (!film && segs[1] && latin(segs[1]) && !KIND.some(([re]) => re.test(segs[1]))) film = segs[1];

  const kind = (KIND.find(([re]) => re.test(title)) || [, 'video'])[1];
  return { song: song.slice(0, 120), film: film.replace(/\s*\(.*$/, '').slice(0, 120),
           filmCredited, singers, kind };
}

/* ---------------- Matching on iTunes ---------------- */

// Hindi/Tamil names are romanised many ways ("Judaiyaan"/"Judaiyan", "Toh"/"To").
// Fold the common variations so equality survives them.
export function fold(s, { keepParens = false } = {}) {
  let v = String(s || '').toLowerCase();
  if (!keepParens) v = v.replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\s[-–—]\s.*$/, '');
  return v.normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .replace(/h/g, '').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k')
    .replace(/ee|ie/g, 'i').replace(/oo/g, 'u').replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1');
}
const cleanTrack = s => String(s || '').replace(/\s*[([]\s*(from|feat\.?|ft\.?)\b[^)\]]*[)\]]/gi, '').trim();

// Apple allows roughly 20 searches a minute per IP and answers 429 beyond that.
const ITUNES_GAP_MS = 3000;
let itunesNext = 0, itunesBlockedUntil = 0;
async function itunes(path) {
  if (Date.now() < itunesBlockedUntil) return null;
  const wait = itunesNext - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  itunesNext = Date.now() + ITUNES_GAP_MS;
  const r = await fetch(`https://itunes.apple.com/${path}`, { signal: AbortSignal.timeout(10000) });
  if (r.status === 403 || r.status === 429) { itunesBlockedUntil = Date.now() + 60000; return null; }
  if (!r.ok) return null;
  return (await r.json().catch(() => null))?.results || [];
}

/** How well an iTunes track fits the upload: 0 = different song, 3+ = confident. */
function score(t, c) {
  const want = fold(c.song), name = fold(cleanTrack(t.trackName));
  // "Kuchh Na Kaho, Pt. 1" may match "Kuchh Na Kaho"; "Vibe-U Venuma Teaser Theme" may not.
  if (!name || !(name === want || (want.length > 5 && Math.abs(name.length - want.length) <= 4 &&
      (name.startsWith(want) || want.startsWith(name))))) return 0;
  let s = 1;
  const film = fold(c.film);
  // The film is often only in the track name: 'Orjenmam (From "Chitukurinji")'.
  const where = fold(`${t.collectionName} ${t.trackName}`, { keepParens: true });
  const filmHit = film.length > 2 && where.includes(film);
  if (filmHit) s += 2;
  else if (c.filmCredited && film.length > 2) s -= 1;   // credits name another film: same title, other song
  const artist = fold(t.artistName);
  if (c.singers.map(x => fold(x)).some(x => x.length > 3 && artist.includes(x))) s += 2;
  // For singles the second title segment is usually the artist ("Latt | Paradox").
  else if (!filmHit && !c.filmCredited && film.length > 3 && artist.includes(film)) s += 2;
  return s;
}

/** Best iTunes song for a classified upload. Needs the film or a singer to agree. */
export async function matchOnItunes(c) {
  // iTunes matches every word of the term, so a singer it credits differently
  // hides the song. Try the most specific term first, then relax.
  const terms = [...new Set([c.film && `${c.song} ${c.film}`, c.singers[0] && `${c.song} ${c.singers[0]}`, c.song]
    .filter(Boolean))];
  for (const term of terms) {
    const results = await itunes(`search?${new URLSearchParams({
      term, entity: 'song', country: 'IN', limit: '15' })}`);
    if (!results) return { error: 'itunes unavailable' };
    let best = null, bestScore = 0;
    for (const t of results) {
      const s = score(t, c);
      // Equal scores: the earliest release is the original, not a later re-release.
      if (s > bestScore || (s === bestScore && best && t.releaseDate < best.releaseDate)) { best = t; bestScore = s; }
    }
    if (bestScore >= 3) return { track: best };
  }
  return { track: null };
}

/** iTunes track -> our song row. */
function fromItunes(t, fallbackLang) {
  const genre = t.primaryGenreName || null;
  return {
    itunes_id: t.trackId,
    title: cleanTrack(t.trackName).slice(0, 200),
    artists: String(t.artistName || '').slice(0, 300),
    primary: String(t.artistName || '').split(/\s*(?:,|&)\s*/)[0].slice(0, 120) || 'Unknown',
    album: cleanTrack(t.collectionName || '').replace(/\s*-\s*(single|ep)$/i, '').slice(0, 200) || null,
    album_itunes_id: t.collectionId || null,
    release_date: t.releaseDate ? t.releaseDate.slice(0, 10) : null,
    cover: t.artworkUrl100 ? t.artworkUrl100.replace(/\/\d+x\d+bb\./, '/600x600bb.') : null,
    preview: t.previewUrl || null,
    duration_s: t.trackTimeMillis ? Math.round(t.trackTimeMillis / 1000) : null,
    genre,
    // "Punjabi Pop" counts as Punjabi; "Indian Pop" says nothing, so use the channel's.
    language: Object.entries(GENRE_LANG).find(([k]) => String(genre).toLowerCase().includes(k))?.[1]
              || fallbackLang || null,
  };
}

/* ---------------- Storing ---------------- */

/** Upsert artist, album, song and its sources in one round trip. Returns the song id. */
export async function saveSong(s, yt = null) {
  const rows = await sql`
    with a as (
      insert into artists (name) values (${s.primary})
      on conflict (name_lc) do update set name = artists.name
      returning id
    ), al as (
      insert into albums (title, artist_id, release_date, cover_url, itunes_id)
      select ${s.album}::text, a.id, ${s.release_date}::date, ${s.cover}::text, ${s.album_itunes_id}::bigint
      from a where ${s.album}::text is not null and ${s.album_itunes_id}::bigint is not null
      on conflict (itunes_id) do update set cover_url = coalesce(excluded.cover_url, albums.cover_url)
      returning id
    ), so as (
      insert into songs (title, artist_id, artists, album_id, language, genre, duration_s,
                         release_date, cover_url, itunes_id)
      select ${s.title}::text, a.id, ${s.artists}::text, (select id from al), ${s.language}::text,
             ${s.genre}::text, ${s.duration_s}::int, ${s.release_date}::date, ${s.cover}::text,
             ${s.itunes_id}::bigint
      from a
      on conflict (itunes_id) do update set
        language  = coalesce(songs.language, excluded.language),
        cover_url = coalesce(excluded.cover_url, songs.cover_url)
      returning id
    ), pv as (
      insert into song_sources (song_id, provider, external_id, url, kind, full_length)
      select so.id, 'itunes_preview', ${String(s.itunes_id)}::text, ${s.preview}::text, 'preview', false
      from so where ${s.preview}::text is not null
      on conflict do nothing
    ), yt as (
      insert into song_sources (song_id, provider, external_id, url, kind, full_length, published_at)
      select so.id, 'youtube', ${yt?.id ?? null}::text,
             'https://www.youtube.com/watch?v=' || ${yt?.id ?? null}::text, ${yt?.kind ?? null}::text,
             true, ${yt?.published || null}::timestamptz
      from so where ${yt?.id ?? null}::text is not null
      on conflict do nothing
    )
    select id from so`;
  return rows[0]?.id ?? null;
}

/* ---------------- Jobs ---------------- */

/** Read every label feed and record uploads we have not seen, classified. */
export async function collectUploads() {
  const feeds = await Promise.allSettled(LABELS.map(fetchFeed));
  const errors = feeds.filter(f => f.status === 'rejected').map(f => f.reason.message);
  const videos = feeds.flatMap(f => f.status === 'fulfilled' ? f.value : []);
  if (!videos.length) return { seen: 0, added: 0, errors };

  const known = new Set((await sql`select video_id from yt_videos where video_id = any(${videos.map(v => v.id)})`)
    .map(r => r.video_id));
  const fresh = videos.filter(v => !known.has(v.id));
  if (fresh.length) {
    const rows = fresh.map(v => {
      const c = classify(v);
      return {
        video_id: v.id, channel_id: v.label.id, label: v.label.name, language: v.label.lang,
        title: v.title.slice(0, 300), published_at: v.published || null,
        status: c.skip ? 'skipped' : 'new',
        reason: c.skip || JSON.stringify(c),
      };
    });
    await sql`insert into yt_videos (video_id, channel_id, label, language, title, published_at, status, reason)
      select * from json_to_recordset(${JSON.stringify(rows)}::json) as x(
        video_id text, channel_id text, label text, language text, title text,
        published_at timestamptz, status text, reason text)
      on conflict do nothing`;
  }
  return { seen: videos.length, added: fresh.length, errors };
}

/**
 * Match queued uploads on iTunes until the time budget runs out. Unmatched ones
 * are retried on later runs for two weeks - iTunes often lags YouTube by a day.
 */
export async function matchQueued({ budgetMs = 45000 } = {}) {
  const stop = Date.now() + budgetMs;
  const queue = await sql`
    select video_id, language, published_at, reason from yt_videos
    where status in ('new', 'unmatched') and tries < 6
      and published_at > now() - interval '14 days'
      and (checked_at is null or checked_at < now() - interval '20 hours')
    order by tries, published_at desc
    limit 200`;
  let matched = 0, missed = 0;
  for (const q of queue) {
    if (Date.now() > stop) break;
    const c = JSON.parse(q.reason);
    const res = await matchOnItunes(c);
    if (res.error) break;                                  // rate limited - try next run
    let songId = null;
    if (res.track) {
      songId = await saveSong(fromItunes(res.track, q.language),
                              { id: q.video_id, kind: c.kind, published: q.published_at });
    }
    await sql`update yt_videos set status = ${songId ? 'matched' : 'unmatched'}, song_id = ${songId},
              tries = tries + 1, checked_at = now() where video_id = ${q.video_id}`;
    songId ? matched++ : missed++;
  }
  return { queued: queue.length, matched, missed };
}

/** Apple Music's most-played songs in India, stored as the 'apple-in' chart. */
export async function refreshAppleChart() {
  // Apple updates it daily and the feed is flaky - don't spend iTunes time on it every run.
  const fresh = await sql`select 1 from chart_entries
                          where chart = 'apple-in' and updated_at > now() - interval '6 hours' limit 1`;
  if (fresh.length) return { chart: 'fresh' };
  let feed = null;
  for (let i = 0; i < 2 && !feed; i++) {
    const r = await fetch('https://rss.marketingtools.apple.com/api/v2/in/music/most-played/100/songs.json',
                          { signal: AbortSignal.timeout(6000) }).catch(() => null);
    feed = r && r.ok ? (await r.json().catch(() => null))?.feed?.results : null;
  }
  if (!feed?.length) return { chart: 0, error: 'apple chart unavailable' };
  // One lookup call returns full details (preview, album, duration) for all ids.
  const tracks = await itunes(`lookup?id=${feed.map(f => f.id).join(',')}&country=IN&entity=song`);
  if (!tracks) return { chart: 0, error: 'itunes unavailable' };
  const byId = new Map(tracks.filter(t => t.wrapperType === 'track').map(t => [String(t.trackId), t]));
  const ranked = [];
  for (const [i, f] of feed.entries()) {
    const t = byId.get(String(f.id));
    if (!t) continue;
    const id = await saveSong(fromItunes(t, null));
    if (id) ranked.push({ rank: i + 1, song_id: id });
  }
  await sql`delete from chart_entries where chart = 'apple-in'`;
  if (ranked.length) {
    await sql`insert into chart_entries (chart, rank, song_id)
      select 'apple-in', rank, song_id from json_to_recordset(${JSON.stringify(ranked)}::json)
        as x(rank int, song_id bigint)
      on conflict do nothing`;
  }
  return { chart: ranked.length };
}
