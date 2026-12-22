import { all, one } from './db.ts';
import { notify } from './bus.ts';
import { shiftInfo, who } from './util.ts';
import { createTicket } from './tickets.ts';

const SCOPE = `a.active AND a.status NOT IN ('in_transit','ng','maintenance','acceptance')`;
export const CHECKLIST = [['wheels', 'Wheels / castors roll freely'], ['brake', 'Brake holds'], ['frame', 'Frame / welds intact'], ['tag', 'RFID tag + label readable'], ['clean', 'Clean, no debris']];

export function healthRoutes(app: any, db: any) {
  app.get('/api/health-check/overview', async (req: any) => {
    const cur = shiftInfo(), date = req.query.date || cur.date, shift = req.query.shift || cur.shift;
    const areas = await all(db, `SELECT ar.id, ar.name, count(a.id)::int total, count(h.id)::int done, count(h.id) FILTER (WHERE h.result='OK')::int ok, count(h.id) FILTER (WHERE h.result='NG')::int ng
      FROM areas ar LEFT JOIN assets a ON a.area_id=ar.id AND ${SCOPE} LEFT JOIN health_checks h ON h.asset_id=a.id AND h.shift_date=$1 AND h.shift=$2
      WHERE ar.kind<>'external' GROUP BY ar.id,ar.name,ar.sort HAVING count(a.id)>0 ORDER BY ar.sort`, [date, shift]);
    const sum = (k: string) => areas.reduce((s, r) => s + r[k], 0);
    const ng = await all(db, `SELECT h.asset_id,h.area_id,h.severity,h.ng_code,h.note,h.at,h.by_user FROM health_checks h WHERE h.shift_date=$1 AND h.shift=$2 AND h.result='NG' ORDER BY h.at DESC LIMIT 20`, [date, shift]);
    const sess = await one(db, 'SELECT * FROM health_sessions WHERE shift_date=$1 AND shift=$2', [date, shift]);
    return { date, shift, current: date === cur.date && shift === cur.shift, areas, totals: { total: sum('total'), done: sum('done'), ok: sum('ok'), ng: sum('ng'), pending: sum('total') - sum('done') }, ng, session: sess || null, checklist: CHECKLIST };
  });
  app.get('/api/health-check/pending', async (req: any) => {
    const { date, shift } = shiftInfo(), { area = null, q = null } = req.query;
    return all(db, `SELECT a.id,a.type,a.subtype,a.area_id,a.status FROM assets a WHERE ${SCOPE} AND ($3::text IS NULL OR a.area_id=$3) AND ($4::text IS NULL OR a.id ILIKE '%'||$4||'%')
      AND NOT EXISTS (SELECT 1 FROM health_checks h WHERE h.asset_id=a.id AND h.shift_date=$1 AND h.shift=$2) ORDER BY a.id LIMIT 40`, [date, shift, area || null, q || null]);
  });
  app.post('/api/health-check', async (req: any, reply: any) => {
    const b = req.body || {}, by = who(req), { date, shift } = shiftInfo(); const a = await one(db, 'SELECT id,area_id FROM assets WHERE id=$1', [String(b.asset_id || '').toUpperCase()]);
    if (!a) return reply.code(404).send({ error: 'Unknown asset' }); if (!['OK', 'NG'].includes(b.result)) return reply.code(422).send({ error: 'result must be OK or NG' });
    if (b.result === 'NG' && (!b.ng_code || !['minor', 'major', 'critical'].includes(b.severity))) return reply.code(422).send({ error: 'NG needs a defect type and severity' });
    let ticket: any = null;
    await db.tx(async (tx: any) => {
      await tx.query('DELETE FROM health_checks WHERE asset_id=$1 AND shift_date=$2 AND shift=$3', [a.id, date, shift]);
      await tx.query(`INSERT INTO health_checks(asset_id,shift_date,shift,area_id,result,severity,items,ng_code,note,by_user) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [a.id, date, shift, a.area_id, b.result, b.result === 'NG' ? b.severity : null, JSON.stringify(b.items || {}), b.ng_code || null, b.note || null, by]);
      await tx.query('UPDATE assets SET last_check_at=now(), last_check_result=$2 WHERE id=$1', [a.id, b.result]);
      if (b.result === 'NG') { const t: any = await createTicket(tx, { asset_id: a.id, severity: b.severity, ng_code: b.ng_code, issue: (b.note || b.ng_code) + ' (daily check)' }, by); ticket = t.error ? { existing: t.id } : t; }
    });
    notify(['health', 'assets', 'tickets']); return { ok: true, ticket_id: ticket?.id || ticket?.existing || null };
  });
  app.post('/api/health-check/bulk-ok', async (req: any) => {     // supervisor shortcut: everything left in an area is fine
    const { date, shift } = shiftInfo(), by = who(req), rows = await all(db, `SELECT a.id,a.area_id FROM assets a WHERE ${SCOPE} AND a.area_id=$3 AND NOT EXISTS (SELECT 1 FROM health_checks h WHERE h.asset_id=a.id AND h.shift_date=$1 AND h.shift=$2)`, [date, shift, req.body?.area]);
    for (const r of rows) { await db.query(`INSERT INTO health_checks(asset_id,shift_date,shift,area_id,result,by_user) VALUES($1,$2,$3,$4,'OK',$5)`, [r.id, date, shift, r.area_id, by]); await db.query(`UPDATE assets SET last_check_at=now(), last_check_result='OK' WHERE id=$1`, [r.id]); }
    notify(['health', 'assets']); return { marked: rows.length };
  });
  app.post('/api/health-check/signoff', async (req: any) => {
    const { date, shift } = shiftInfo(), by = who(req);
    const miss = await all(db, `SELECT a.id FROM assets a WHERE ${SCOPE} AND NOT EXISTS (SELECT 1 FROM health_checks h WHERE h.asset_id=a.id AND h.shift_date=$1 AND h.shift=$2)`, [date, shift]);
    await db.query('INSERT INTO health_sessions(shift_date,shift,signed_off_by,signed_off_at) VALUES($1,$2,$3,now()) ON CONFLICT (shift_date,shift) DO UPDATE SET signed_off_by=$3, signed_off_at=now()', [date, shift, by]);
    for (const m of miss) await db.query('INSERT INTO health_not_found(shift_date,shift,asset_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [date, shift, m.id]);
    notify(['health']); return { ok: true, not_checked: miss.length };
  });
}
