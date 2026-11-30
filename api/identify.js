// Identify the song actually playing, from the audio itself.
//
// Station metadata is often a compilation or programme name (BIG 92.7 sends
// "All Time Hits | SongsMp3.Info"). Fingerprinting listens to a few seconds of
// the stream and matches it against a commercial catalogue.
//
// Needs AUDD_API_TOKEN in the environment. Without it this returns a clear
// "not configured" response rather than pretending.
import { json, bad } from './_db.js';
import { isJunkTitle } from './_meta.js';
import { identifyFromAudio, captureAudio, transcribeAudio } from './_fingerprint.js';
import { songsFromTranscript } from './_lyrics.js';

const cache = new Map();   // url -> { at, result }

async function auddIdentify(streamUrl, token) {
  const body = new URLSearchParams({
    url: streamUrl,
    api_token: token,
    return: 'spotify',          // gives us a real Spotify id when it matches
  });
  const r = await fetch('https://api.audd.io/', {
    method: 'POST',
    body,
    signal: AbortSignal.timeout(25000),   // it samples ~10s of audio first
  });
  const d = await r.json().catch(() => null);
  if (!d) return { error: 'Recognition service returned nothing' };
  if (d.status === 'error') return { error: d.error?.error_message || 'Recognition failed' };
  if (!d.result) return { title: null };          // listened, matched nothing
  const { title, artist, album, release_date, spotify } = d.result;
  if (!title || isJunkTitle(title)) return { title: null };
  return {
    title,
    artist: artist || null,
    album: album || null,
    released: release_date || null,
    spotify_id: spotify?.id || null,
    spotify_url: spotify?.external_urls?.spotify || null,
  };
}

export default async function handler(req, res) {
  const url = (req.method === 'POST' ? (await readJson(req)).url : req.query.url);
  if (!url) return bad(res, 'url required');

  const acoustid = (process.env.ACOUSTID_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  const audd = (process.env.AUDD_API_TOKEN || '').trim().replace(/^["']|["']$/g, '');
  if (!acoustid && !audd && !(process.env.GROQ_API_KEY || '').trim()) {
    return json(res, 501, {
      error: 'not_configured',
      message: 'Song recognition is not set up. Add ACOUSTID_API_KEY (free, ' +
               'acoustid.org/new-application) or GROQ_API_KEY (free, console.groq.com).',
    });
  }

  const hit = cache.get(url);
  if (hit && !req.query.debug && Date.now() - hit.at < 45000)
    return json(res, 200, { ...hit.result, cached: true });

  try {
    // Free path first; fall back to AudD only if it is configured.
    // Fetch the audio once and reuse it for every recogniser.
    const groqKey = (process.env.GROQ_API_KEY || '').trim();
    let audio = null;
    if (acoustid || groqKey) {
      audio = await captureAudio(url);
      if (audio.error && !audd) {
        return json(res, 502, { error: 'recognition_failed', message: audio.error });
      }
    }

    let result = null;
    let firstError = audio && audio.error ? audio.error : null;
    if (acoustid && audio && !audio.error) {
      const fp = await identifyFromAudio(url, acoustid, audio);
      if (fp.error) firstError = firstError || fp.error;
      else if (fp.title) { result = { ...fp, provider: 'acoustid' }; }
    }
    if (audd && (!result || !result.title)) {
      const alt = await auddIdentify(url, audd);
      if (alt && !alt.error && alt.title) result = { ...alt, provider: 'audd' };
      else if (alt && alt.error) firstError = firstError || alt.error;
    }
    // Last resort: transcribe the lyrics and search the hook. Works where
    // fingerprinting fails because it only needs the words, not an exact master.
    if ((!result || !result.title) && groqKey && audio && !audio.error) {
      {
        const tr = await transcribeAudio(audio.buf, groqKey);
        if (req.query.debug) {
          const dbg = tr.text ? await songsFromTranscript(tr.text) : { hooks: [], candidates: [] };
          return json(res, 200, {
            debug: true, bytes: audio.bytes, attempts: audio.attempts,
            transcriptError: tr.error || null,
            transcript: (tr.text || '').slice(0, 400),
            hooks: dbg.hooks, candidates: dbg.candidates.slice(0, 3),
          });
        }
        if (tr.text) {
          const { hooks, candidates } = await songsFromTranscript(tr.text);
          if (candidates.length) {
            const top = candidates[0];
            result = {
              title: top.title, artist: top.artist, album: top.album,
              artwork: top.artwork, provider: 'lyrics',
              hook: top.matchedHook, hooks, candidates: candidates.slice(0, 5),
            };
          }
        }
      }
    }

    if (!result) {
      // Nothing matched. Report the first real failure if there was one,
      // otherwise say plainly that we listened and found nothing.
      if (firstError) return json(res, 502, { error: 'recognition_failed', message: firstError });
      return json(res, 200, { title: null, provider: acoustid ? 'acoustid' : 'lyrics' });
    }
    cache.set(url, { at: Date.now(), result });
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    return json(res, 200, result);
  } catch (e) {
    return json(res, 504, { error: 'timeout', message: 'Recognition timed out' });
  }
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return {}; }
}
