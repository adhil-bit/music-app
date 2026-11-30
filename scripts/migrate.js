// Apply db/migrations/*.sql in order, once each.
//   node --env-file=.env.local scripts/migrate.js
// Uses the direct (unpooled) connection: migrations hold a session open.
import { readdir, readFile } from 'node:fs/promises';
import { Pool } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) { console.error('Set DATABASE_URL_UNPOOLED (or DATABASE_URL)'); process.exit(1); }

const dir = new URL('../db/migrations/', import.meta.url);
const pool = new Pool({ connectionString: url });
const db = await pool.connect();
try {
  await db.query(`create table if not exists schema_migrations (
    name text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await db.query('select name from schema_migrations')).rows.map(r => r.name));
  const files = (await readdir(dir)).filter(f => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (done.has(f)) { console.log('  ok   ', f); continue; }
    const body = await readFile(new URL(f, dir), 'utf8');
    await db.query('begin');
    try {
      await db.query(body);
      await db.query('insert into schema_migrations (name) values ($1)', [f]);
      await db.query('commit');
      console.log('  apply', f);
    } catch (e) {
      await db.query('rollback');
      throw new Error(`${f}: ${e.message}`);
    }
  }
} finally {
  db.release();
  await pool.end();
}
