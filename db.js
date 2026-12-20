// NEXA cloud database layer.
// - Cloud (production): PostgreSQL via DATABASE_URL (Supabase / Neon / Railway / Render / docker…).
// - Local fallback: SQLite (built-in node:sqlite) so the platform always runs offline.
// The app is offline-first: the browser keeps working locally and syncs this key/value store to the cloud.
const path = require('path'), fs = require('fs');

let backend = 'sqlite', pgPool = null, sq = null, sqlFile = '';
const now = () => Date.now();

async function init(root) {
  const url = String(process.env.DATABASE_URL || '').trim();
  if (url && /^postgres(ql)?:\/\//i.test(url)) {
    try {
      const pg = require('pg');
      const ssl = /sslmode=require|supabase|neon\.tech|render\.com|railway/i.test(url) ? { rejectUnauthorized: false } : undefined;
      pgPool = new pg.Pool({ connectionString: url, ssl, max: 5, connectionTimeoutMillis: 8000 });
      await pgPool.query('select 1');
      await pgPool.query('create table if not exists nexa_kv (k text primary key, v text not null, updated_at bigint)');
      backend = 'postgres';
      return { backend, cloud: true };
    } catch (e) {
      console.error('[db] postgres unavailable (' + e.message + ') — falling back to local SQLite');
      try { if (pgPool) await pgPool.end(); } catch (e2) {}
      pgPool = null;
    }
  }
  const file = process.env.NEXA_DB_FILE || path.join(root, '.nexa', 'nexa.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const { DatabaseSync } = require('node:sqlite');
  sq = new DatabaseSync(file);
  sq.exec('create table if not exists nexa_kv (k text primary key, v text not null, updated_at integer)');
  backend = 'sqlite'; sqlFile = file;
  return { backend, cloud: false, file };
}

async function get(k) {
  if (pgPool) { const r = await pgPool.query('select v from nexa_kv where k=$1', [k]); return r.rows[0] ? r.rows[0].v : null; }
  const r = sq.prepare('select v from nexa_kv where k=?').get(k); return r ? r.v : null;
}
async function put(k, v) {
  const ts = now();
  if (pgPool) { await pgPool.query('insert into nexa_kv (k,v,updated_at) values ($1,$2,$3) on conflict (k) do update set v=excluded.v, updated_at=excluded.updated_at', [k, String(v), ts]); return; }
  sq.prepare('insert into nexa_kv (k,v,updated_at) values (?,?,?) on conflict(k) do update set v=excluded.v, updated_at=excluded.updated_at').run(k, String(v), ts);
}
async function all(prefix) {
  const out = {};
  if (pgPool) {
    const r = prefix ? await pgPool.query('select k,v from nexa_kv where k like $1', [prefix + '%']) : await pgPool.query('select k,v from nexa_kv');
    r.rows.forEach(x => { out[x.k] = x.v; });
  } else {
    const rows = prefix ? sq.prepare('select k,v from nexa_kv where k like ?').all(prefix + '%') : sq.prepare('select k,v from nexa_kv').all();
    rows.forEach(x => { out[x.k] = x.v; });
  }
  return out;
}
async function del(k) {
  if (pgPool) { await pgPool.query('delete from nexa_kv where k=$1', [k]); return; }
  sq.prepare('delete from nexa_kv where k=?').run(k);
}
async function status() {
  let count = 0;
  try {
    if (pgPool) count = +(await pgPool.query('select count(*)::int as n from nexa_kv')).rows[0].n;
    else count = +sq.prepare('select count(*) as n from nexa_kv').get().n;
  } catch (e) {}
  return { backend, cloud: backend === 'postgres', entries: count, file: sqlFile || undefined };
}
async function close() {
  try { if (pgPool) await pgPool.end(); } catch (e) {}
  try { if (sq) sq.close(); } catch (e) {}
  pgPool = null; sq = null;
}

module.exports = { init, get, put, all, del, status, close };
