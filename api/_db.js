// Shared helpers for the RadioHub API routes.
// DATABASE_URL lives only in Vercel's environment - never in the client bundle.
import { neon } from '@neondatabase/serverless';

// Lazy: routes that never touch the database (nowplaying, identify) import the
// helpers below, and must not fail just because DATABASE_URL is absent.
let _sql = null;
const client = () => (_sql ??= neon(process.env.DATABASE_URL));
export const sql = (strings, ...vals) => client()(strings, ...vals);
sql.unsafe = (...a) => client().unsafe(...a);

export function json(res, status, body, cache = 'no-store') {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.status(status).end(JSON.stringify(body));
}

export const bad = (res, msg, status = 400) => json(res, status, { error: msg });

/** Usernames are the whole identity here, so keep them predictable but not fussy.
 *  Allows @ and + so handles like "adhil@18137" work. Stored as plain text and
 *  always parameterised into SQL / escaped into HTML. */
export function cleanUsername(raw) {
  const u = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (u.length < 2 || u.length > 24) return null;
  if (!/^[A-Za-z0-9]/.test(u)) return null;              // must start with a letter or digit
  if (!/^[A-Za-z0-9 ._@+-]+$/.test(u)) return null;
  return u;
}

export const cleanName = (raw, max = 60) => {
  const v = String(raw ?? '').trim().replace(/\s+/g, ' ');
  return v && v.length <= max ? v : null;
};

/** Every write is scoped to the caller's own user row. */
export async function findUser(username) {
  const u = cleanUsername(username);
  if (!u) return null;
  const rows = await sql`select id, username from users where username_lc = lower(${u})`;
  return rows[0] || null;
}

export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}
