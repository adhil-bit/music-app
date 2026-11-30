// Turn a rough lyric transcript into a song name.
//
// Speech models cannot transcribe sung Indian lyrics cleanly - most of the
// output is noise. But the *hook* (the title phrase) repeats, and that survives.
// So: find the most repeated phrase, then look it up in a music catalogue.
// Proven on live radio: "...तौबा तौबा... तौबा तौबा..." -> "Tauba Tauba" (Karan Aujla).

const STOP = new Set(`the a an and or of in on at to for is are was were be been am
हैं है था थे में से को का की के पर और है तो ही भी नहीं यह वह जो कि तेरा मेरा
ஒரு என்று இந்த அந்த மற்றும் ஆக உள்ள`.split(/\s+/).filter(Boolean));

/** Most-repeated 1-3 word phrase, ignoring filler. */
export function extractHook(text, max = 4) {
  const words = String(text || '')
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .split(/\s+/).filter(w => w.length > 1);
  if (words.length < 4) return [];

  const counts = new Map();
  for (const n of [2, 3, 1]) {                    // 2-word hooks are the sweet spot
    for (let i = 0; i + n <= words.length; i++) {
      const gram = words.slice(i, i + n);
      if (gram.every(w => STOP.has(w.toLowerCase()))) continue;
      if (n === 1 && (STOP.has(gram[0].toLowerCase()) || gram[0].length < 4)) continue;
      const key = gram.join(' ').toLowerCase();
      const prev = counts.get(key) || { n, hits: 0, text: gram.join(' ') };
      prev.hits++;
      counts.set(key, prev);
    }
  }
  const repeated = [...counts.values()]
    .filter(c => c.hits >= 2)
    .sort((a, b) => (b.hits * b.n) - (a.hits * a.n) || b.n - a.n);
  if (repeated.length) return repeated.slice(0, max);

  // Nothing repeated (a verse, or only one chorus captured). Fall back to the
  // longest distinctive phrases - song titles are often a line from the lyric.
  const phrases = [];
  for (let i = 0; i + 3 <= words.length; i += 3) {
    const gram = words.slice(i, i + 3).filter(w => !STOP.has(w.toLowerCase()));
    if (gram.length >= 2) phrases.push({ n: gram.length, hits: 1, text: gram.join(' ') });
  }
  return phrases.slice(0, max);
}

/** iTunes Search: free, no key, and it knows Indian film music. */
export async function searchSong(term, limit = 4) {
  const qs = new URLSearchParams({ term, media: 'music', entity: 'song', limit: String(limit) });
  try {
    const r = await fetch(`https://itunes.apple.com/search?${qs}`,
                          { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return [];
    const d = await r.json();
    return (d.results || []).map(x => ({
      title: x.trackName,
      artist: x.artistName,
      album: x.collectionName || null,
      artwork: x.artworkUrl100 || null,
      preview: x.previewUrl || null,
    }));
  } catch { return []; }
}

/** Hooks -> candidate songs, best first. */
export async function songsFromTranscript(text) {
  const hooks = extractHook(text);
  if (!hooks.length) return { hooks: [], candidates: [] };
  const seen = new Set();
  const candidates = [];
  for (const h of hooks.slice(0, 3)) {
    for (const s of await searchSong(h.text)) {
      const k = (s.title + '|' + s.artist).toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      candidates.push({ ...s, matchedHook: h.text, hookHits: h.hits });
    }
    if (candidates.length >= 6) break;
  }
  return { hooks: hooks.map(h => ({ text: h.text, hits: h.hits })), candidates };
}
