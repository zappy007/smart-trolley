import QRCode from 'qrcode';
import { all, one, Q } from './db.ts';
import { notify } from './bus.ts';
import { num, who } from './util.ts';

const COLS: [string, string, string[]][] = [['available', 'Available', ['available']], ['kitting', 'Kitting / loading', ['kitting']], ['transit', 'In transit', ['in_transit']], ['in_use', 'At line · in use', ['in_use']],
  ['return', 'Empty · return', ['returning']], ['repair', 'NG / repair', ['ng', 'maintenance']], ['acceptance', 'User acceptance', ['acceptance']], ['hold', 'QC hold', ['hold']]];
const MOVES: Record<string, string[]> = { available: ['kitting'], kitting: ['available'], in_use: ['returning', 'available'], returning: ['available'] };
const STATUS_OF: Record<string, string> = { available: 'available', kitting: 'kitting', return: 'returning' };
const SORTS = ['id', 'status', 'area_id', 'last_move_at', 'next_pm_at', 'status_since', 'subtype'];

export function assetRoutes(app: any, db: any) {
  // ---- Screen 02: Kanban
  app.get('/api/kanban', async (req: any) => {
    const { area = null, type = null, q = null } = req.query;
    const rows = await all(db, `WITH r AS (
        SELECT a.id,a.type,a.subtype,a.status,a.area_id,a.load_qty,a.part_no,a.status_since,a.next_pm_at, m.expected_at,
          row_number() OVER (PARTITION BY a.status ORDER BY a.status_since) rn, count(*) OVER (PARTITION BY a.status) cnt
        FROM assets a LEFT JOIN LATERAL (SELECT expected_at FROM movements x WHERE x.asset_id=a.id AND x.status='in_transit' ORDER BY id DESC LIMIT 1) m ON a.status='in_transit'
        WHERE a.active AND ($1::text IS NULL OR a.area_id=$1) AND ($2::text IS NULL OR a.type=$2) AND ($3::text IS NULL OR a.id ILIKE '%'||$3||'%'))
      SELECT *, round(extract(epoch FROM now()-status_since)/60)::int mins, round(extract(epoch FROM now()-expected_at)/60)::int late_min FROM r WHERE rn<=40 ORDER BY status_since`, [area, type, q]);
    const lim = (await one(db, `SELECT value FROM settings WHERE key='kanban_limits'`))?.value || {};
    const cnt: Record<string, number> = {}; rows.forEach((r) => (cnt[r.status] = r.cnt));
    return { columns: COLS.map(([key, title, st]) => ({ key, title, limit: lim[key] ?? null, count: st.reduce((s, x) => s + (cnt[x] || 0), 0),
      cards: rows.filter((r) => st.includes(r.status)).slice(0, 40).map((r) => ({ id: r.id, type: r.type, subtype: r.subtype, status: r.status, area_id: r.area_id, load_qty: r.load_qty, part_no: r.part_no, mins: r.mins,
        late: r.late_min > 0 ? r.late_min : 0, pm_due: r.next_pm_at && new Date(r.next_pm_at) < new Date(Date.now() + 7 * 86400e3) })) })) };
  });
  app.post('/api/assets/:id/move-status', async (req: any, reply: any) => {
    const a = await one(db, 'SELECT id,status FROM assets WHERE id=$1', [req.params.id]); const to = STATUS_OF[req.body?.to];
    if (!a || !to) return reply.code(404).send({ error: 'Unknown asset or column' });
    if (!(MOVES[a.status] || []).includes(to)) return reply.code(422).send({ error: `A card in “${a.status.replace('_', ' ')}” cannot be moved to “${to}” here. Use Outbound / Inbound / repair flow.` });
    await db.query(`UPDATE assets SET status=$2, status_since=now(), last_move_at=now(), updated_at=now(), load_qty=CASE WHEN $2='available' THEN 0 ELSE load_qty END, part_no=CASE WHEN $2='available' THEN NULL ELSE part_no END WHERE id=$1`, [a.id, to]);
    await db.query(`INSERT INTO events(type,asset_id,by_user,payload) VALUES('status',$1,$2,$3)`, [a.id, who(req), JSON.stringify({ from: a.status, to })]);
    notify(['assets']); return { ok: true };
  });
  app.post('/api/assets/:id/release', async (req: any, reply: any) => {   // QC decision on a held load
    const { action, remarks } = req.body || {}; const a = await one(db, `SELECT id FROM assets WHERE id=$1 AND status='hold'`, [req.params.id]);
    if (!a) return reply.code(409).send({ error: 'Asset is not on QC hold' });
    if (!['accept', 'reject'].includes(action)) return reply.code(422).send({ error: 'action must be accept or reject' });
    await db.query(`UPDATE assets SET status=$2, status_since=now(), last_move_at=now(), updated_at=now() WHERE id=$1`, [a.id, action === 'accept' ? 'in_use' : 'returning']);
    await db.query(`INSERT INTO events(type,asset_id,by_user,payload) VALUES('qc_release',$1,$2,$3)`, [a.id, who(req), JSON.stringify({ action, remarks })]);
    notify(['assets']); return { ok: true };
  });

  // ---- Screen 10 + fleet list
  app.get('/api/assets', async (req: any) => {
    const { q = null, status = null, area = null, type = null, active = '1', sort = 'id', dir = 'asc' } = req.query;
    const limit = Math.min(num(req.query.limit, 50), 200), page = Math.max(num(req.query.page, 1), 1), col = SORTS.includes(sort) ? sort : 'id';
    const where = `($1::text IS NULL OR id ILIKE '%'||$1||'%' OR tag ILIKE '%'||$1||'%') AND ($2::text IS NULL OR status=$2) AND ($3::text IS NULL OR area_id=$3) AND ($4::text IS NULL OR type=$4) AND ($5='all' OR active=($5='1'))`;
    const p = [q || null, status || null, area || null, type || null, String(active)];
    const total = (await one(db, `SELECT count(*)::int c FROM assets WHERE ${where}`, p)).c;
    const rows = await all(db, `SELECT id,type,subtype,status,area_id,capacity,load_qty,part_no,tag,last_move_at,next_pm_at,last_check_result,active,round(extract(epoch FROM now()-last_move_at)/3600)::int idle_h
      FROM assets WHERE ${where} ORDER BY ${col} ${dir === 'desc' ? 'DESC' : 'ASC'}, id LIMIT ${limit} OFFSET ${(page - 1) * limit}`, p);
    return { rows, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
  });
  app.get('/api/areas', async () => all(db, 'SELECT * FROM areas ORDER BY sort'));
  app.post('/api/assets', async (req: any, reply: any) => {
    const b = req.body || {}; if (!['trolley', 'bin'].includes(b.type)) return reply.code(422).send({ error: 'Type must be trolley or bin' });
    if (!(num(b.capacity) > 0)) return reply.code(422).send({ error: 'Capacity must be greater than 0' });
    if (!b.subtype) return reply.code(422).send({ error: 'Choose a subtype' });
    const pre = b.type === 'bin' ? 'BN' : 'TR';
    for (let tries = 0; tries < 3; tries++) {
      const next = (await one(db, `SELECT coalesce(max(substring(id from '[0-9]+$')::int),0)+1 n FROM assets WHERE id LIKE $1`, [pre + '-%'])).n;
      const tagN = (await one(db, `SELECT coalesce(max(substring(tag from '[0-9]+$')::bigint),0)+1 n FROM assets WHERE tag ~ '[0-9]+$'`)).n;
      const id = (b.id || `${pre}-${String(next).padStart(4, '0')}`).toUpperCase(), tag = b.tag || `E200-3412-${String(tagN).padStart(4, '0')}`;
      try {
        const a = await one(db, `INSERT INTO assets(id,type,subtype,status,area_id,capacity,max_load_kg,tag,model,supplier,cost_centre,purchase_date,pm_interval_days,part_group,notes,active)
          VALUES($1,$2,$3,'inactive',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,FALSE) RETURNING *`,
          [id, b.type, b.subtype, b.area_id || 'STORES', num(b.capacity), b.max_load_kg ? num(b.max_load_kg) : null, tag, b.model || null, b.supplier || null, b.cost_centre || null, b.purchase_date || null, num(b.pm_interval_days, 30), b.part_group || null, b.notes || null]);
        notify(['assets']); return a;
      } catch (e: any) { if (b.id || /tag/.test(e.message || '')) return reply.code(409).send({ error: 'ID or RFID tag already exists' }); }
    }
    return reply.code(409).send({ error: 'Could not allocate an ID, try again' });
  });
  app.patch('/api/assets/:id', async (req: any, reply: any) => {
    const b = req.body || {}, f = ['subtype', 'capacity', 'max_load_kg', 'area_id', 'model', 'supplier', 'cost_centre', 'notes', 'pm_interval_days', 'tag', 'part_group'], sets: string[] = [], vals: any[] = [req.params.id];
    for (const k of f) if (k in b) { vals.push(b[k] === '' ? null : b[k]); sets.push(`${k}=$${vals.length}`); }
    if ('active' in b) sets.push(b.active ? `active=TRUE, status=CASE WHEN status='inactive' THEN 'available' ELSE status END` : `active=FALSE, status='inactive'`);
    if (!sets.length) return reply.code(422).send({ error: 'Nothing to change' });
    const a = await one(db, `UPDATE assets SET ${sets.join(',')}, updated_at=now() WHERE id=$1 RETURNING *`, vals).catch(() => null);
    if (!a) return reply.code(404).send({ error: 'Not found or duplicate tag' }); notify(['assets']); return a;
  });
  app.post('/api/assets/:id/commission', async (req: any, reply: any) => {
    const c = req.body?.checks || {}; if (!['tag_reads', 'wheels', 'frame', 'label'].every((k) => c[k] === true)) return reply.code(422).send({ error: 'All commissioning checks must pass' });
    const a = await one(db, `UPDATE assets SET active=TRUE, status='available', status_since=now(), last_move_at=now(), last_pm_at=now(), next_pm_at=now()+(pm_interval_days||' days')::interval, updated_at=now()
      WHERE id=$1 AND status='inactive' RETURNING *`, [req.params.id]);
    if (!a) return reply.code(409).send({ error: 'Asset is not waiting for commissioning' });
    await db.query(`INSERT INTO events(type,asset_id,by_user,payload) VALUES('commission',$1,$2,'{}')`, [a.id, who(req)]); notify(['assets']); return a;
  });
  app.get('/api/assets/:id/label.svg', async (req: any, reply: any) => {
    const a = await one(db, 'SELECT id FROM assets WHERE id=$1', [req.params.id]); if (!a) return reply.code(404).send({ error: 'Not found' });
    return reply.type('image/svg+xml').send(await QRCode.toString(a.id, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }));
  });
}
