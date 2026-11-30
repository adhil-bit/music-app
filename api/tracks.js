import { sql, json, bad, cleanName, findUser, readBody } from './_db.js';
import { isJunkTitle, isIdentArtist } from './_meta.js';

/** Icecast titles are usually "Artist - Song". Split when we safely can. */
function splitTitle(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const parts = s.split(/\s+[-–—]\s+/).map(x => x.trim()).filter(Boolean);
  if (parts.length === 2) {
    const [a, b] = parts;
    if (a.toLowerCase() === b.toLowerCase()) return { title: a, artist: null };
    if (isIdentArtist(a)) return { title: b.slice(0, 200), artist: null };
    return { title: b.slice(0, 200), artist: a.slice(0, 200) };
  }
  if (parts.length > 2) {
    // "MY RADIO DJ - HQ Audio - Aaya Aaya - Bappi Lahidi" — the trailing pair is
    // usually song then artist; keep both and drop the station/branding prefix.
    const artist = parts[parts.length - 1];
    const title = parts[parts.length - 2];
    return { title: title.slice(0, 200),
             artist: isIdentArtist(artist) ? null : artist.slice(0, 200) };
  }
  return { title: s.slice(0, 200), artist: null };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const user = await findUser(req.query.username);
      if (!user) return bad(res, 'Unknown user', 404);
      const pid = Number(req.query.playlist);
      if (!Number.isInteger(pid)) return bad(res, 'Bad playlist id');
      const own = await sql`select id from playlists where id = ${pid} and user_id = ${user.id}`;
      if (!own.length) return bad(res, 'Not found', 404);
      const rows = await sql`
        select id, title, artist, station_name, station_freq, station_band, added_at
        from tracks where playlist_id = ${pid} order by added_at desc limit 500`;
      return json(res, 200, { tracks: rows });
    }

    if (req.method === 'POST') {
      const b = await readBody(req);
      const user = await findUser(b.username);
      if (!user) return bad(res, 'Unknown user', 404);
      const pid = Number(b.playlist);
      if (!Number.isInteger(pid)) return bad(res, 'Bad playlist id');
      const own = await sql`select id from playlists where id = ${pid} and user_id = ${user.id}`;
      if (!own.length) return bad(res, 'Not found', 404);

      const raw = b.raw_title || b.title;
      if (isJunkTitle(raw, b.station_name || ''))
        return bad(res, 'That is not a track title — the station is sending filler');
      const parsed = splitTitle(raw);
      if (!parsed) return bad(res, 'Nothing to save — no track title available');
      const count = await sql`select count(*)::int n from tracks where playlist_id = ${pid}`;
      if (count[0].n >= 500) return bad(res, 'Playlist is full (500 tracks)');

      const rows = await sql`
        insert into tracks (playlist_id, title, artist, raw_title,
                            station_id, station_name, station_freq, station_band)
        values (${pid}, ${parsed.title}, ${parsed.artist}, ${cleanName(b.raw_title, 300)},
                ${b.station_id || null}, ${cleanName(b.station_name, 120)},
                ${b.station_freq || null}, ${b.station_band || null})
        on conflict do nothing
        returning id, title, artist, station_name, station_freq, station_band, added_at`;
      if (!rows.length) return json(res, 200, { duplicate: true });
      return json(res, 201, { track: rows[0] });
    }

    if (req.method === 'DELETE') {
      const user = await findUser(req.query.username);
      if (!user) return bad(res, 'Unknown user', 404);
      const id = Number(req.query.id);
      if (!Number.isInteger(id)) return bad(res, 'Bad track id');
      const rows = await sql`
        delete from tracks t using playlists p
        where t.id = ${id} and t.playlist_id = p.id and p.user_id = ${user.id}
        returning t.id`;
      if (!rows.length) return bad(res, 'Not found', 404);
      return json(res, 200, { deleted: rows[0].id });
    }
    return bad(res, 'Method not allowed', 405);
  } catch (e) {
    return bad(res, 'Database unavailable', 503);
  }
}
