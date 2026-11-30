// Resolving "what is playing" from whatever a station happens to expose.
// Order: ICY on the stream itself, then the host's own API. Roughly a third of
// stations publish ICY; Zeno.fm (189 of ours) and radio.co only answer via API.
import net from 'node:net';
import tls from 'node:tls';

/* ---------- junk filter ---------- */
const FILE_EXT = /\.(mp3|m4a|aac|wav|flac|ogg|opus|wma|mp4|ts)\s*$/i;
const PLACEHOLDER = /^(-+|n\/?a|unknown|untitled|no ?title|null|undefined|live|on ?air|advert(isement)?s?|commercial|jingle|station ?id|ident|music|song|track|radio)$/i;
const IDCODE = /^[A-Z]{2,5}[-_ ]?\d{5,}$/;               // INH109449890
const DATEISH = /^\d{1,4}[-_/.]\d{1,4}([-_/.]\d{1,4})?$/;  // 09-09
// A download-site watermark or station URL, never part of a song title.
const DOMAIN = /\b(?:www\.)?[a-z0-9][a-z0-9-]{1,}\.(com|net|info|org|in|co|me|xyz|biz|tv|fm|mobi|site)\b/i;
// Encoders that broadcast the folder or programme name instead of the track.
const COMPILATION = /\b(all[- ]?time (hits?|favou?rites?)|top ?\d{2,3}|best of|greatest hits|vol\.? ?\d|volume ?\d|playlist|collection|jukebox|non[- ]?stop|mega ?mix|audio ?jukebox|full album|hit ?songs? ?(vol|collection))\b/i;
const PHONEY = /(\+?\d[\d ()-]{8,}\d)/;                   // "+91 8526895841"

/** "X - X" is an ident the encoder repeats, not an artist and a song. */
function isRepeatedHalves(s) {
  const parts = s.split(/\s+[-–—]\s+/).map(x => x.trim().toLowerCase());
  return parts.length === 2 && parts[0] === parts[1] && parts[0].length > 2;
}

/** Is this a real track title, or the stream's filler? */
export function isJunkTitle(raw, stationName = '') {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (s.length < 3 || s.length > 250) return true;
  if (PLACEHOLDER.test(s) || IDCODE.test(s) || DATEISH.test(s)) return true;
  if (FILE_EXT.test(s)) return true;                     // "Top 100 Songs From 80's.m4a"
  if (DOMAIN.test(s)) return true;                       // "All Time Hits | SongsMp3.Info"
  if (COMPILATION.test(s)) return true;                  // a folder name, not a track
  if (PHONEY.test(s)) return true;                       // stations broadcasting a phone number
  if (isRepeatedHalves(s)) return true;                  // "Kora Radio - Kora Radio"
  if (!/[A-Za-zऀ-෿]/.test(s)) return true;     // no letters in any Indic/Latin script
  const norm = x => x.toLowerCase().replace(/[^a-z0-9]/g, '');
  const st = norm(stationName), ns = norm(s);
  // "AHALIA FM 90.4" on station "Ahalia FM" is the ident with the dial appended,
  // so an exact match is not enough - check containment both ways.
  if (st.length > 3 && (ns === st || ns.includes(st) || st.includes(ns))) return true;
  // A name plus a dial frequency is a station ident, never a song.
  if (/\b(fm|am|radio)\b/i.test(s) && /\b\d{2,4}(\.\d)?\b/.test(s) && s.split(/\s+/).length <= 6)
    return true;
  return false;
}

/* ---------- ICY on the stream ---------- */
function readIcy(rawUrl, timeoutMs = 4500) {
  return new Promise(resolve => {
    let u; try { u = new URL(rawUrl); } catch { return resolve(null); }
    if (!/^https?:$/.test(u.protocol)) return resolve(null);
    const secure = u.protocol === 'https:';
    const port = u.port ? Number(u.port) : (secure ? 443 : 80);
    const sock = (secure ? tls : net).connect(
      { host: u.hostname, port, servername: u.hostname });

    let buf = Buffer.alloc(0), metaint = null, done = false;
    const finish = t => { if (!done) { done = true; try { sock.destroy(); } catch {} resolve(t); } };
    const timer = setTimeout(() => finish(null), timeoutMs);
    sock.on('connect', () => sock.write(
      `GET ${(u.pathname || '/') + (u.search || '')} HTTP/1.0\r\nHost: ${u.host}\r\n` +
      `User-Agent: RadioHub/1.0\r\nIcy-MetaData: 1\r\nAccept: */*\r\n\r\n`));
    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      if (metaint === null) {
        const end = buf.indexOf('\r\n\r\n');
        if (end === -1) { if (buf.length > 16384) finish(null); return; }
        const m = buf.subarray(0, end).toString('latin1').match(/icy-metaint:\s*(\d+)/i);
        if (!m) return finish(null);
        metaint = Number(m[1]);
        buf = buf.subarray(end + 4);
      }
      if (buf.length < metaint + 1) return;
      const len = buf[metaint] * 16;
      if (len === 0) return finish(null);
      if (buf.length < metaint + 1 + len) return;
      const t = buf.subarray(metaint + 1, metaint + 1 + len).toString('utf8')
                   .match(/StreamTitle='([^']*)'/);
      finish(t && t[1].trim() ? t[1].trim() : null);
    });
    sock.on('error', () => finish(null));
    sock.on('end', () => finish(null));
    sock.on('close', () => { clearTimeout(timer); finish(null); });
  });
}

/* ---------- Zeno.fm: metadata arrives as server-sent events ---------- */
function readZeno(mount, timeoutMs = 5000) {
  return new Promise(resolve => {
    const host = 'api.zeno.fm';
    const sock = tls.connect({ host, port: 443, servername: host });
    let buf = '', done = false;
    const finish = t => { if (!done) { done = true; try { sock.destroy(); } catch {} resolve(t); } };
    const timer = setTimeout(() => finish(null), timeoutMs);
    sock.on('connect', () => sock.write(
      `GET /mounts/metadata/subscribe/${encodeURIComponent(mount)} HTTP/1.1\r\n` +
      `Host: ${host}\r\nUser-Agent: RadioHub/1.0\r\n` +
      `Accept: text/event-stream\r\nConnection: close\r\n\r\n`));
    sock.on('data', d => {
      buf += d.toString('utf8');
      const m = buf.match(/"streamTitle"\s*:\s*"([^"]*)"/);
      if (m) return finish(m[1].trim() || null);
      if (buf.length > 8192) finish(null);
    });
    sock.on('error', () => finish(null));
    sock.on('close', () => { clearTimeout(timer); finish(null); });
  });
}

/* ---------- AzuraCast: /api/nowplaying ---------- */
async function readAzuracast(base) {
  try {
    const r = await fetch(`${base}/api/nowplaying`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const d = await r.json();
    const first = Array.isArray(d) ? d[0] : d;
    const song = first?.now_playing?.song;
    if (!song) return null;
    return (song.artist ? `${song.artist} - ${song.title}` : song.title)?.trim() || null;
  } catch { return null; }
}

/* ---------- plain Icecast: /status-json.xsl ---------- */
async function readIcecast(base, mount) {
  try {
    const r = await fetch(`${base}/status-json.xsl`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const d = await r.json();
    let src = d?.icestats?.source;
    if (!src) return null;
    if (!Array.isArray(src)) src = [src];
    // Prefer the mount we are actually listening to.
    const hit = src.find(x => mount && String(x.listenurl || '').endsWith(mount)) || src[0];
    return (hit?.title || hit?.yp_currently_playing || '').trim() || null;
  } catch { return null; }
}

/* ---------- radio.co ---------- */
async function readRadioCo(id) {
  try {
    const r = await fetch(`https://public.radio.co/stations/${id}/status`,
                          { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const d = await r.json();
    return d?.current_track?.title?.trim() || null;
  } catch { return null; }
}

/** Try every source we have for this URL and return the first usable title. */
/** A leading "Some FM Radio - " or "site.com - " is branding, not the artist. */
export const isIdentArtist = a =>
  !!a && (/\b(radio|fm|f\.m|mp3|music ?station)\b/i.test(a) || DOMAIN.test(a));

export async function resolveNowPlaying(url, stationName = '') {
  let host = '';
  try { host = new URL(url).hostname; } catch { return { title: null, source: null }; }

  const attempts = [['icy', () => readIcy(url)]];
  if (/(^|\.)zeno(live)?\.fm$/i.test(host)) {
    let mount = '';
    try { mount = new URL(url).pathname.replace(/^\/+/, ''); } catch {}
    if (mount) attempts.push(['zeno', () => readZeno(mount)]);
  }
  const rc = url.match(/radio\.co\/(s[0-9a-f]+)/i);
  if (rc) attempts.push(['radio.co', () => readRadioCo(rc[1])]);

  // Generic hosts: try the two panel APIs that actually answer.
  try {
    const u = new URL(url);
    const base = `${u.protocol}//${u.host}`;
    const mount = u.pathname.replace(/^\/+/, '');
    attempts.push(['azuracast', () => readAzuracast(base)]);
    attempts.push(['icecast', () => readIcecast(base, mount)]);
  } catch {}

  for (const [source, run] of attempts) {
    const t = await run();
    if (t && !isJunkTitle(t, stationName)) return { title: t, source };
  }
  return { title: null, source: null };
}
