import crypto from 'node:crypto';
import { all, one } from './db.ts';
import { notify } from './bus.ts';
import { DEMO } from './auth.ts';

/** Reader / scanner gateway. Authenticates with an API key (not a user login), de-duplicates by event_id, accepts batches (e.g. after a network outage). */
export function ingestRoutes(app: any, db: any) {
  const KEY = process.env.INGEST_API_KEY || (DEMO ? 'demo-reader-key' : '');
  const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  app.post('/api/ingest/scan', async (req: any, reply: any) => {
    if (!KEY || !same(String(req.headers['x-api-key'] || ''), KEY)) return reply.code(401).send({ error: 'Invalid API key' });
    const list = Array.isArray(req.body?.events) ? req.body.events : [req.body];
    if (list.length > 500) return reply.code(413).send({ error: 'Max 500 events per request' });
    const areas = new Set((await all(db, 'SELECT id FROM areas')).map((a) => a.id)); let accepted = 0, duplicates = 0, moved = 0; const unknown: string[] = [], invalid: number[] = [];
    const readers = new Map((await all(db, 'SELECT id,area_id,active FROM readers')).map((r) => [r.id, r])); const seen = new Set<string>();
    for (const [i, e] of list.entries()) {
      const rd = e?.reader_id ? readers.get(String(e.reader_id).toUpperCase()) : null;
      if (rd && !rd.active) { invalid.push(i); continue; }
      if (rd) { seen.add(rd.id); if (!e.area) e.area = rd.area_id; }
      const tag = e?.tag || e?.asset_id; if (!tag) { invalid.push(i); continue; }
      const eid = String(e.event_id || `${e.reader_id}|${tag}|${e.ts}`);
      if (!(await one(db, 'INSERT INTO ingest_events(event_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING event_id', [eid]))) { duplicates++; continue; }
      const a = await one(db, 'SELECT id,area_id,status FROM assets WHERE tag=$1 OR id=$1', [String(tag).toUpperCase() === String(tag) ? tag : String(tag)]);
      await db.query(`INSERT INTO scans(at,asset_id,ok,method,by_user) VALUES($1,$2,$3,$4,$5)`, [e.ts ? new Date(e.ts) : new Date(), a?.id || tag, !!a, 'reader', 'reader:' + (e.reader_id || '?')]);
      if (!a) { unknown.push(String(tag)); continue; } accepted++;
      const area = e.area && areas.has(String(e.area).toUpperCase()) ? String(e.area).toUpperCase() : null;
      if (area && area !== a.area_id && a.status !== 'in_transit') { await db.query('UPDATE assets SET area_id=$2, last_move_at=now(), updated_at=now() WHERE id=$1', [a.id, area]); moved++; }
      if (area && a.status === 'in_transit') await db.query(`INSERT INTO events(type,asset_id,by_user,payload) VALUES('dock_read',$1,$2,$3)`, [a.id, 'reader:' + (e.reader_id || '?'), JSON.stringify({ area })]);
    }
    for (const id of seen) await db.query('UPDATE readers SET last_seen=now() WHERE id=$1', [id]);
    if (seen.size) notify(['readers']);
    if (accepted) notify(['assets', 'scans']);
    return { accepted, duplicates, moved, unknown, invalid };
  });
}
