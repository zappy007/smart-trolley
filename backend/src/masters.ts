import { all, one } from './db.ts';
import { notify } from './bus.ts';
import { num, who, startOfDay } from './util.ts';

const rid = (s: any) => String(s || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
export const newRoutes = (db: any) => db.query(`INSERT INTO routes(from_area,to_area,allowed,needs_approval,travel_min) SELECT f.id,t.id,TRUE,t.kind='external',20 FROM areas f,areas t WHERE f.id<>t.id AND f.kind<>'external' ON CONFLICT DO NOTHING`);

/** Locations, products, readers and tags, movement history, approvals, overdue list, load verification, movement report. */
export function masterRoutes(app: any, db: any) {
  // ---- locations
  app.post('/api/areas', async (req: any, reply: any) => {
    const b = req.body || {}, id = rid(b.id); if (!id || !String(b.name || '').trim()) return reply.code(422).send({ error: 'Location ID and name are required' });
    if (await one(db, 'SELECT 1 x FROM areas WHERE id=$1', [id])) return reply.code(409).send({ error: `Location ${id} already exists` });
    const r = await one(db, 'INSERT INTO areas(id,name,kind,zone,min_stock,sort) VALUES($1,$2,$3,$4,$5,50) RETURNING *', [id, b.name.trim(), b.external ? 'external' : 'area', b.zone || 'Other', Math.max(0, num(b.min_stock, 0))]);
    await newRoutes(db); notify(['assets', 'settings']); return r;
  });
  app.put('/api/areas/:id', async (req: any, reply: any) => {
    const b = req.body || {}; const r = await one(db, 'UPDATE areas SET name=coalesce($2,name), zone=coalesce($3,zone), min_stock=coalesce($4,min_stock) WHERE id=$1 RETURNING *', [req.params.id, b.name || null, b.zone || null, b.min_stock === undefined ? null : Math.max(0, num(b.min_stock))]);
    if (!r) return reply.code(404).send({ error: 'Unknown location' }); notify(['assets', 'settings']); return r;
  });

  // ---- products
  const prod = async (req: any, reply: any, create: boolean) => {
    const b = req.body || {}, pn = String(create ? b.part_no || b.code : req.params.part_no || '').trim();
    if (!pn || !String(b.name || '').trim()) return reply.code(422).send({ error: 'Product code and name are required' });
    const ex = await one(db, 'SELECT 1 x FROM products WHERE part_no=$1', [pn]);
    if (create && ex) return reply.code(409).send({ error: `Product ${pn} already exists` }); if (!create && !ex) return reply.code(404).send({ error: 'Unknown product' });
    const r = await one(db, `INSERT INTO products(part_no,name,category,unit,customer,units_per_container) VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT (part_no) DO UPDATE SET name=$2, category=$3, unit=$4, customer=$5, units_per_container=$6 RETURNING *`,
      [pn, b.name.trim(), b.category || 'Unspecified', b.unit || 'pcs', b.customer || null, Math.max(1, num(b.units_per_container, 12))]);
    notify(['assets']); return r;
  };
  app.post('/api/products', (req: any, reply: any) => prod(req, reply, true));
  app.put('/api/products/:part_no', (req: any, reply: any) => prod(req, reply, false));
  app.get('/api/products/in-use', async () => all(db, `SELECT p.part_no, p.name, p.category, p.unit, count(a.id)::int containers, coalesce(sum(a.load_qty),0)::int qty,
      count(DISTINCT a.area_id)::int locations FROM products p JOIN assets a ON a.part_no=p.part_no AND a.active GROUP BY p.part_no ORDER BY qty DESC`));
  // verify what is on a trolley against what was scanned
  app.post('/api/loads/verify', async (req: any, reply: any) => {
    const b = req.body || {}, a = await one(db, 'SELECT * FROM assets WHERE id=$1 OR tag=$1', [String(b.asset_id || '').trim().toUpperCase()]);
    if (!a) return reply.code(404).send({ error: 'Trolley / bin not found' });
    if (!a.part_no) return reply.code(409).send({ error: `${a.id} carries no load. Nothing to verify` });
    const partOk = !b.part_no || b.part_no === a.part_no, batchOk = !b.batch || String(b.batch).trim().toUpperCase() === String(a.batch || '').toUpperCase(), match = partOk && batchOk;
    const result = ['verify', 'accept', 'hold'].includes(b.result) ? b.result : 'verify';
    if (result === 'accept' && !match) return reply.code(422).send({ error: 'Part or batch does not match the load. Choose Hold, or scan again', match, expected: { part_no: a.part_no, batch: a.batch } });
    if (result === 'hold') await db.query(`UPDATE assets SET status='hold', status_since=now(), updated_at=now() WHERE id=$1 AND status IN ('in_use','available','kitting','returning')`, [a.id]);
    await db.query(`INSERT INTO events(type,asset_id,by_user,payload) VALUES('load_check',$1,$2,$3)`, [a.id, who(req), JSON.stringify({ result, match, part_no: b.part_no, batch: b.batch })]);
    notify(['assets']); return { match, partOk, batchOk, result, expected: { part_no: a.part_no, batch: a.batch, qty: a.load_qty, area: a.area_id } };
  });

  // ---- readers and tags
  app.get('/api/readers', async () => all(db, `SELECT r.*, a.name area_name FROM readers r LEFT JOIN areas a ON a.id=r.area_id ORDER BY r.id`));
  app.post('/api/readers', async (req: any, reply: any) => {
    const b = req.body || {}, id = rid(b.id); if (!id || !String(b.name || '').trim() || !b.area_id) return reply.code(422).send({ error: 'Reader ID, name and installed location are required' });
    if (!(await one(db, 'SELECT 1 x FROM areas WHERE id=$1', [b.area_id]))) return reply.code(422).send({ error: 'Unknown location' });
    if (await one(db, 'SELECT 1 x FROM readers WHERE id=$1', [id])) return reply.code(409).send({ error: `Reader ${id} already exists` });
    const r = await one(db, 'INSERT INTO readers(id,name,area_id) VALUES($1,$2,$3) RETURNING *', [id, b.name.trim(), b.area_id]); notify(['readers']); return r;
  });
  app.put('/api/readers/:id', async (req: any, reply: any) => {
    const b = req.body || {}; const r = await one(db, 'UPDATE readers SET name=coalesce($2,name), area_id=coalesce($3,area_id), active=coalesce($4,active) WHERE id=$1 RETURNING *', [req.params.id, b.name || null, b.area_id || null, b.active === undefined ? null : !!b.active]);
    if (!r) return reply.code(404).send({ error: 'Unknown reader' }); notify(['readers']); return r;
  });
  app.post('/api/assets/:id/tag', async (req: any, reply: any) => {
    const tag = String(req.body?.tag || '').trim(); if (tag.length < 4) return reply.code(422).send({ error: 'Enter or scan the tag value' });
    const a = await one(db, 'SELECT id,tag FROM assets WHERE id=$1', [req.params.id]); if (!a) return reply.code(404).send({ error: 'Trolley / bin not found' });
    const other = await one(db, 'SELECT id FROM assets WHERE tag=$1 AND id<>$2', [tag, a.id]); if (other) return reply.code(409).send({ error: `Tag already assigned to ${other.id}` });
    await db.query('UPDATE assets SET tag=$2, updated_at=now() WHERE id=$1', [a.id, tag]);
    await db.query(`INSERT INTO events(type,asset_id,by_user,payload) VALUES('tag_assign',$1,$2,$3)`, [a.id, who(req), JSON.stringify({ old: a.tag, tag })]);
    notify(['assets', 'readers']); return { ok: true, id: a.id, tag };
  });
  app.get('/api/tags/recent', async () => all(db, `SELECT at, asset_id, by_user, payload->>'tag' tag, payload->>'old' old FROM events WHERE type='tag_assign' ORDER BY id DESC LIMIT 20`));

  // ---- movement history (filters + paging)
  app.get('/api/movements', async (req: any) => {
    const q = req.query, w: string[] = [], p: any[] = []; const add = (c: string, v: any) => { p.push(v); w.push(c.replace('?', '$' + p.length)); };
    if (q.from) add('coalesce(m.departed_at,m.created_at) >= ?', q.from); if (q.to) add('coalesce(m.departed_at,m.created_at) <= ?', q.to);
    if (q.type) add('m.kind = ?', q.type); if (q.status) add('m.status = ?', q.status); if (q.area) { p.push(q.area); w.push(`(m.from_area=$${p.length} OR m.to_area=$${p.length})`); }
    if (q.q) add(`(m.asset_id ILIKE ? OR m.part_no ILIKE ? OR m.batch ILIKE ? OR m.departed_by ILIKE ?)`.replace(/\?/g, '$' + (p.length + 1)), '%' + q.q + '%');
    const where = w.length ? 'WHERE ' + w.join(' AND ') : '', limit = Math.min(Number(q.limit) || 25, 200), page = Math.max(1, Number(q.page) || 1);
    const total = (await one(db, `SELECT count(*)::int n FROM movements m ${where}`, p)).n;
    const rows = await all(db, `SELECT m.*, a.subtype FROM movements m LEFT JOIN assets a ON a.id=m.asset_id ${where} ORDER BY coalesce(m.departed_at,m.created_at) DESC, m.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, p);
    return { rows, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
  });

  // ---- approvals
  app.get('/api/approvals', async () => ({
    pending: await all(db, `SELECT m.*, a.subtype, a.capacity FROM movements m JOIN assets a ON a.id=m.asset_id WHERE m.status='awaiting_approval' ORDER BY m.created_at`),
    decided: await all(db, `SELECT m.id, m.asset_id, m.to_area, m.status, m.approved_by, m.remarks, m.departed_at, m.created_at FROM movements m WHERE (m.approved_by IS NOT NULL OR m.status='rejected' AND m.judgement IS NULL) AND m.created_at > now()-interval '7 days' ORDER BY m.id DESC LIMIT 15`),
  }));
  app.post('/api/movements/:id/reject', async (req: any, reply: any) => {
    const reason = String(req.body?.reason || '').trim(); if (!reason) return reply.code(422).send({ error: 'Give a reason for rejecting' });
    const m = await one(db, `UPDATE movements SET status='rejected', remarks=$2, approved_by=$3 WHERE id=$1 AND status='awaiting_approval' RETURNING *`, [req.params.id, reason, who(req) + ' (rejected)']);
    if (!m) return reply.code(404).send({ error: 'Nothing to reject' }); notify(['movements']); return m;
  });

  // ---- overdue
  app.get('/api/overdue', async () => {
    const sel = `SELECT m.id, m.asset_id, m.from_area, m.to_area, m.qty, m.part_no, m.departed_by, m.departed_at, m.expected_at, a.subtype,
      round(extract(epoch FROM now()-m.expected_at)/60)::int late_min FROM movements m JOIN assets a ON a.id=m.asset_id WHERE m.status='in_transit'`;
    return { overdue: await all(db, sel + ' AND m.expected_at < now() ORDER BY m.expected_at'), soon: await all(db, sel + ` AND m.expected_at >= now() AND m.expected_at < now()+interval '30 minutes' ORDER BY m.expected_at`) };
  });

  // ---- movement report (date range, type)
  app.get('/api/reports/movements', async (req: any) => {
    const to = req.query.to ? new Date(req.query.to) : new Date(), from = req.query.from ? new Date(req.query.from) : new Date(to.getTime() - 30 * 864e5), type = req.query.type || null;
    const base = `FROM movements m WHERE coalesce(m.departed_at,m.created_at) BETWEEN $1 AND $2 AND ($3::text IS NULL OR m.kind=$3)`, p = [from, to, type];
    const kpi = await one(db, `SELECT count(*)::int requested, count(*) FILTER (WHERE status='received')::int received, count(*) FILTER (WHERE status='rejected')::int rejected,
      count(*) FILTER (WHERE status='hold')::int hold, coalesce(round(avg(greatest(extract(epoch FROM received_at-coalesce(departed_at,created_at)),0)/3600) FILTER (WHERE received_at IS NOT NULL)::numeric,1),0)::float mean_hours ${base}`, p);
    const daily = await all(db, `SELECT to_char(date_trunc('day', coalesce(m.departed_at,m.created_at) AT TIME ZONE 'UTC'),'YYYY-MM-DD') AS "day", count(*)::int requested, count(*) FILTER (WHERE status='received')::int received, count(*) FILTER (WHERE status='rejected')::int rejected ${base} GROUP BY 1 ORDER BY 1`, p);
    const routes = await all(db, `SELECT from_area, to_area, count(*)::int n, count(*) FILTER (WHERE status='rejected')::int rejected ${base} GROUP BY 1,2 ORDER BY n DESC LIMIT 10`, p);
    const codes = await all(db, `SELECT code, count(*)::int n ${base} AND code IS NOT NULL GROUP BY 1 ORDER BY n DESC LIMIT 10`, p);
    return { from, to, type, kpi, daily, routes, codes };
  });
}
