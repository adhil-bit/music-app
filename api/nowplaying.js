import { json, bad } from './_db.js';
import { resolveNowPlaying } from './_meta.js';

const cache = new Map();   // url -> { at, title, source }

export default async function handler(req, res) {
  const url = req.query.url;
  if (!url) return bad(res, 'url required');
  const station = req.query.station || '';

  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 20000)
    return json(res, 200, { title: hit.title, source: hit.source, cached: true });

  const { title, source } = await resolveNowPlaying(url, station);
  cache.set(url, { at: Date.now(), title, source });
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  return json(res, 200, { title, source });
}
