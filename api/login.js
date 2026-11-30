// Username-only sign-in. This is an identity, NOT authentication: anyone who
// types the name gets that account. Store nothing sensitive against it.
import { sql, json, bad, cleanUsername, readBody } from './_db.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return bad(res, 'POST only', 405);
  const { username } = await readBody(req);
  const u = cleanUsername(username);
  if (!u) return bad(res, 'Use 2-24 characters. Letters, numbers and . _ - @ + are allowed, starting with a letter or number.');

  try {
    const rows = await sql`
      insert into users (username) values (${u})
      on conflict (username_lc) do update set seen_at = now()
      returning id, username, created_at`;
    const user = rows[0];
    const pl = await sql`
      select p.id, p.name, count(t.id)::int as tracks
      from playlists p left join tracks t on t.playlist_id = p.id
      where p.user_id = ${user.id}
      group by p.id order by p.created_at`;
    return json(res, 200, { user: { id: user.id, username: user.username }, playlists: pl });
  } catch (e) {
    return bad(res, 'Database unavailable', 503);
  }
}
