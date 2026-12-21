import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

/**
 * One tiny DB interface, two engines:
 *  - DATABASE_URL set  -> real PostgreSQL via `pg` Pool (production, high load)
 *  - otherwise         -> PGlite (embedded Postgres, zero-setup dev/demo)
 * All SQL is plain Postgres so nothing changes when the team moves to a server DB.
 */
export interface Q { query(sql: string, params?: any[]): Promise<{ rows: any[]; rowCount?: number }> }
export interface DB extends Q { tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; engine: string; close(): Promise<void> }

let db: DB;
export const getDb = () => db;

// pg returns BIGINT/NUMERIC as strings; make COUNT()/SUM() come back as numbers.
async function makePg(url: string): Promise<DB> {
  const pg: any = (await import('pg')).default;
  pg.types.setTypeParser(20, (v: string) => parseInt(v, 10));
  pg.types.setTypeParser(1700, (v: string) => parseFloat(v));
  pg.types.setTypeParser(1082, (v: string) => v); // DATE stays 'YYYY-MM-DD'
  const pool = new pg.Pool({ connectionString: url, max: Number(process.env.PG_POOL_MAX || 20) });
  return {
    engine: 'postgres',
    query: (s, p) => pool.query(s, p),
    async tx(fn) {
      const c = await pool.connect();
      try { await c.query('BEGIN'); const r = await fn({ query: (s, p) => c.query(s, p) }); await c.query('COMMIT'); return r; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    },
    close: () => pool.end(),
  };
}

async function makeLite(dir?: string): Promise<DB> {
  const { PGlite } = await import('@electric-sql/pglite');
  const lite: any = new PGlite(dir, {
    parsers: { 20: (v: string) => parseInt(v, 10), 1700: (v: string) => parseFloat(v), 1082: (v: string) => v },
  });
  await lite.waitReady;
  return {
    engine: 'pglite',
    query: (s, p) => lite.query(s, p),
    tx: (fn) => lite.transaction((t: any) => fn({ query: (s: string, p?: any[]) => t.query(s, p) })),
    close: () => lite.close(),
  };
}

export async function initDb(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  db = url ? await makePg(url) : await makeLite(process.env.PGLITE_DIR === 'memory' ? undefined : (process.env.PGLITE_DIR || './data/pglite'));
  const sql = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema.sql'), 'utf8');
  for (const stmt of sql.split(/;\s*\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('--') || s.includes('CREATE'))) {
    await db.query(stmt.replace(/^--.*$/gm, ''));
  }
  return db;
}

export const one = async (q: Q, sql: string, p?: any[]) => (await q.query(sql, p)).rows[0];
export const all = async (q: Q, sql: string, p?: any[]) => (await q.query(sql, p)).rows;
