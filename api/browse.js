// Public catalogue reads. Cached at Vercel's edge: the catalogue changes a few
// times a day, so every visitor need not reach the database.
//   GET /api/browse?section=new[&lang=Tamil][&days=45]   songs released recently
//   GET /api/browse?section=top                          Apple Music top songs, India
//   GET /api/browse?song=123                             one song with all its sources
import { sql, json, bad } from './_db.js';

const CACHE = 'public, s-maxage=900, stale-while-revalidate=3600';

// One row per song: its best YouTube upload (full video > lyrical > audio) and preview.
const songFields = () => sql`
  s.id, s.title, s.artists, s.language, s.genre, s.duration_s, s.cover_url,
  to_char(s.release_date, 'YYYY-MM-DD') as release_date, al.title as album,
  (select external_id from song_sources y where y.song_id = s.id and y.provider = 'youtube'
    order by case y.kind when 'video' then 0 when 'lyrical' then 1 else 2 end, y.published_at desc
    limit 1) as youtube_id,
  (select url from song_sources p where p.song_id = s.id and p.provider = 'itunes_preview' limit 1) as preview_url`;

export default async function handler(req, res) {
  if (req.method !== 'GET') return bad(res, 'GET only', 405);
  try {
    const { section, lang, song } = req.query;

    if (song) {
      const id = Number(song);
      if (!Number.isInteger(id)) return bad(res, 'Bad song id');
      const rows = await sql`select ${songFields()} from songs s left join albums al on al.id = s.album_id
                             where s.id = ${id}`;
      if (!rows.length) return bad(res, 'Not found', 404);
      const sources = await sql`select provider, external_id, url, kind, full_length
                                from song_sources where song_id = ${id} order by provider, kind`;
      return json(res, 200, { song: { ...rows[0], sources } }, CACHE);
    }

    if (section === 'new') {
      const days = Math.min(120, Math.max(1, Number(req.query.days) || 45));
      const l = typeof lang === 'string' && lang && lang !== 'All' ? lang.slice(0, 40) : null;
      // A single and its album release share a title and artist - show one of them.
      const rows = await sql`
        select * from (
          select distinct on (lower(s.title), s.artist_id) ${songFields()}, s.first_seen
          from songs s left join albums al on al.id = s.album_id
          where s.release_date >= current_date - ${days}::int
            and (${l}::text is null or s.language = ${l}::text)
          order by lower(s.title), s.artist_id,
                   (exists (select 1 from song_sources y where y.song_id = s.id and y.provider = 'youtube')) desc,
                   s.release_date
        ) x
        order by (youtube_id is not null) desc, release_date desc, first_seen desc
        limit 120`;
      return json(res, 200, { songs: rows.map(({ first_seen, ...r }) => r) }, CACHE);
    }

    if (section === 'top') {
      const rows = await sql`
        select c.rank, ${songFields()}
        from chart_entries c join songs s on s.id = c.song_id left join albums al on al.id = s.album_id
        where c.chart = 'apple-in' order by c.rank limit 100`;
      return json(res, 200, { songs: rows }, CACHE);
    }

    return bad(res, 'Use section=new, section=top or song=<id>');
  } catch (e) {
    return bad(res, 'Database unavailable', 503);
  }
}
