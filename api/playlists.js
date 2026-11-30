import { sql, json, bad, cleanName, findUser, readBody } from './_db.js';

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const user = await findUser(req.query.username);
      if (!user) return bad(res, 'Unknown user', 404);
      const rows = await sql`
        select p.id, p.name, count(t.id)::int as tracks
        from playlists p left join tracks t on t.playlist_id = p.id
        where p.user_id = ${user.id}
        group by p.id order by p.created_at`;
      return json(res, 200, { playlists: rows });
    }

    if (req.method === 'POST') {
      const body = await readBody(req);
      const user = await findUser(body.username);
      if (!user) return bad(res, 'Unknown user', 404);
      const name = cleanName(body.name);
      if (!name) return bad(res, 'Playlist needs a name (max 60 chars)');
      const count = await sql`select count(*)::int n from playlists where user_id = ${user.id}`;
      if (count[0].n >= 50) return bad(res, 'Playlist limit reached (50)');
      const rows = await sql`
        insert into playlists (user_id, name) values (${user.id}, ${name})
        on conflict do nothing returning id, name`;
      if (!rows.length) return bad(res, 'You already have a playlist with that name', 409);
      return json(res, 201, { playlist: { ...rows[0], tracks: 0 } });
    }

    if (req.method === 'DELETE') {
      const user = await findUser(req.query.username);
      if (!user) return bad(res, 'Unknown user', 404);
      const id = Number(req.query.id);
      if (!Number.isInteger(id)) return bad(res, 'Bad playlist id');
      // user_id in the WHERE is what stops one user deleting another's playlist
      const rows = await sql`
        delete from playlists where id = ${id} and user_id = ${user.id} returning id`;
      if (!rows.length) return bad(res, 'Not found', 404);
      return json(res, 200, { deleted: rows[0].id });
    }
    return bad(res, 'Method not allowed', 405);
  } catch (e) {
    return bad(res, 'Database unavailable', 503);
  }
}
