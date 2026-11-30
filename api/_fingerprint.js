// Free song recognition: Chromaprint (fpcalc) + AcoustID + MusicBrainz.
//
// AcoustID only accepts fingerprints, never audio, so we must run fpcalc
// ourselves: pull a few seconds of the stream, decode it, hash it, look it up.
// Free API key from https://acoustid.org/new-application - no card, no quota tier.
import { spawn } from 'node:child_process';
import { writeFile, unlink, chmod } from 'node:fs/promises';
import path from 'node:path';

const FPCALC = path.join(process.cwd(), 'api', 'bin', 'fpcalc');
// Read for a fixed time and fingerprint whatever arrived. A byte target alone
// is wrong: bitrates vary 32-320kbps, so any fixed size is either far too much
// audio for the time budget or far too little to match.
const READ_MS = 32_000;         // long enough for a chorus to come round twice
const HARD_MS = 42_000;         // safety net on the connection itself
// Bitrates run 24-320kbps, so bytes are a poor proxy for duration. 24KB is a
// few seconds even on a 32kbps stream - enough for a lyric hook.
const MIN_BYTES = 24_000;
const MAX_BYTES = 700_000;
const TARGET_BYTES = 480_000;   // ~30s at 128kbps
const SAMPLE_SECS = 12;         // what we actually fingerprint

/** Pull the first chunk of a live stream. Browser-ish headers: several CDNs
 *  reject anything that does not look like a player. */
/** Some stations close the connection after a few seconds. Reconnect until we
 *  have enough audio or the clock runs out, instead of giving up on 4 seconds. */
async function grabAudio(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), HARD_MS);
  const deadline = Date.now() + READ_MS;
  const chunks = [];
  let total = 0, attempts = 0;
  try {
    while (total < TARGET_BYTES && Date.now() < deadline && attempts < 6) {
      attempts++;
      const got = await readOnce(url, ctrl, deadline);
      if (got.chunks.length) { chunks.push(...got.chunks); total += got.bytes; }
      if (got.fatal) break;
      if (got.bytes === 0) break;                 // nothing coming; stop retrying
    }
    if (total < MIN_BYTES)
      return { error: total === 0
        ? 'the station blocks our server from reading its audio'
        : `only ${Math.round(total / 1024)}KB of audio arrived — too little to match` };
    return { buf: Buffer.concat(chunks, total), bytes: total, attempts };
  } finally { clearTimeout(timer); }
}

async function readOnce(url, ctrl, deadline) {
  const chunks = [];
  let bytes = 0;
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
                      '(KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        'Accept': '*/*',
        'Icy-MetaData': '0',
      },
    });
    if (!r.ok || !r.body) return { chunks, bytes, fatal: true };
    const reader = r.body.getReader();
    while (bytes < MAX_BYTES && Date.now() < deadline) {
      const { done, value } = await reader.read();
      if (done) break;                       // closed early - caller reconnects
      chunks.push(value);
      bytes += value.length;
    }
    try { await reader.cancel(); } catch {}
    return { chunks, bytes, fatal: false };
  } catch (e) {
    return { chunks, bytes, fatal: e.name === 'AbortError' };
  }
}

function runFpcalc(file) {
  return new Promise(resolve => {
    const p = spawn(FPCALC, ['-json', '-length', String(SAMPLE_SECS), file]);
    let out = '', err = '';
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (err += d));
    p.on('error', e => resolve({ error: e.message }));
    p.on('close', code => {
      if (code !== 0) return resolve({ error: err.trim() || `fpcalc exit ${code}` });
      try {
        const d = JSON.parse(out);
        resolve({ fingerprint: d.fingerprint, duration: Math.round(d.duration) });
      } catch { resolve({ error: 'could not parse fpcalc output' }); }
    });
  });
}

/** AcoustID -> MusicBrainz recording, with artist credits. */
async function acoustidLookup(fingerprint, duration, key) {
  const qs = new URLSearchParams({
    client: key, format: 'json', duration: String(duration),
    fingerprint, meta: 'recordings+releasegroups+compress',
  });
  const r = await fetch('https://api.acoustid.org/v2/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: qs,
    signal: AbortSignal.timeout(12000),
  });
  const d = await r.json().catch(() => null);
  if (!d) return { error: 'AcoustID returned nothing' };
  if (d.status !== 'ok') {
    const msg = d.error?.message || 'AcoustID error';
    return { error: /invalid api key/i.test(msg)
      ? 'AcoustID rejected the key — use the *application* key from acoustid.org/api-key, not the user key'
      : msg };
  }

  const best = (d.results || [])
    .filter(x => x.recordings?.length)
    .sort((a, b) => (b.score || 0) - (a.score || 0))[0];
  if (!best) return { title: null };

  const rec = best.recordings[0];
  return {
    title: rec.title || null,
    artist: (rec.artists || []).map(a => a.name).join(', ') || null,
    album: rec.releasegroups?.[0]?.title || null,
    score: Number((best.score || 0).toFixed(3)),
    musicbrainz_id: rec.id || null,
  };
}

/** Transcribe the captured audio. Groq hosts Whisper large-v3 on a free tier;
 *  it handles every Indian language and needs no binary in the function.
 *  The audio is held in memory for one request and never stored. */
export async function transcribeAudio(buf, key, filename = 'clip.mp3') {
  const form = new FormData();
  form.append('file', new Blob([buf], { type: 'audio/mpeg' }), filename);
  form.append('model', 'whisper-large-v3-turbo');
  form.append('response_format', 'json');
  try {
    const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(30000),
    });
    const d = await r.json().catch(() => null);
    if (!r.ok) return { error: d?.error?.message || `transcription HTTP ${r.status}` };
    return { text: (d?.text || '').trim() };
  } catch (e) {
    return { error: e.name === 'TimeoutError' ? 'transcription timed out' : e.message };
  }
}

/** Grab audio once and hand the same bytes to both recognisers. */
export async function captureAudio(url) {
  return grabAudio(url);
}

export async function identifyFromAudio(url, key, preFetched = null) {
  const got = preFetched || await grabAudio(url);
  if (got.error) return { error: got.error };

  const tmp = `/tmp/fp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.bin`;
  try {
    await writeFile(tmp, got.buf);
    try { await chmod(FPCALC, 0o755); } catch {}   // permissions are not always preserved
    const fp = await runFpcalc(tmp);
    if (fp.error) return { error: `fingerprint failed: ${fp.error}` };
    if (!fp.fingerprint) return { error: 'no fingerprint produced' };
    return await acoustidLookup(fp.fingerprint, fp.duration, key);
  } finally {
    try { await unlink(tmp); } catch {}
  }
}
