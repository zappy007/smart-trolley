import { all, one, Q } from './db.ts';
import { notify } from './bus.ts';
import { who, startOfDay } from './util.ts';

// which trolley types may carry which product category (plant rule; becomes editable later)
const READY = ['available', 'kitting', 'in_use', 'returning'];
const _d = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

/** "Restrict operations by assigned location": non-admins with a location list may only act in those locations. */
export async function locationBlocked(q: Q, user: any, area: string) {
  if (!user || user.role === 'admin' || !Array.isArray(user.areas) || !user.areas.length) return false;
  return (await one(q, `SELECT value FROM settings WHERE key='restrict_location'`))?.value === true && !user.areas.includes(area);
}

export async function checkRules(q: Q, b: any, user?: any) {
  const a = await one(q, 'SELECT * FROM assets WHERE id=$1', [b.asset_id]);
  const COMPAT: Record<string, string[]> = (await one(q, `SELECT value FROM settings WHERE key='compat'`))?.value || {};
  const set = async (k: string, d: boolean) => { const v = (await one(q, `SELECT value FROM settings WHERE key=$1`, [k]))?.value; return v === undefined ? d : v === true; };
  const enfRoutes = await set('enforce_routes', true), enfCompat = await set('enforce_compat', true), restrict = await set('restrict_location', false);
  const cap = Number((await one(q, `SELECT value FROM settings WHERE key='capacity_warn_pct'`))?.value ?? 90);
  const res: { level: 'PASS' | 'WARN' | 'BLOCK'; text: string }[] = [];
  if (!a) return { results: [{ level: 'BLOCK', text: 'Unknown trolley / bin ID' }], block: true };
  const route = await one(q, 'SELECT * FROM routes WHERE from_area=$1 AND to_area=$2', [a.area_id, b.to_area]);
  const to = await one(q, 'SELECT name FROM areas WHERE id=$1', [b.to_area]);
  res.push(!to ? { level: 'BLOCK', text: 'Choose a destination' }
    : route?.allowed || !enfRoutes ? { level: 'PASS', text: enfRoutes ? `Route ${a.area_id} → ${b.to_area} is allowed` : 'Route check is switched off in Plant rules' } : { level: 'BLOCK', text: `Route ${a.area_id} → ${b.to_area} is not allowed` });
  if (restrict && user && user.role !== 'admin' && Array.isArray(user.areas) && user.areas.length && !user.areas.includes(a.area_id)) res.push({ level: 'BLOCK', text: `You are not assigned to location ${a.area_id}` });
  res.push(READY.includes(a.status) ? { level: 'PASS', text: `Asset status “${a.status}” can depart` } : { level: 'BLOCK', text: `Asset is “${a.status}” and cannot be moved` });
  const prod = b.part_no ? await one(q, 'SELECT * FROM products WHERE part_no=$1', [b.part_no]) : null;
  if (prod && enfCompat) res.push((COMPAT[a.subtype] || []).includes(prod.category) ? { level: 'PASS', text: `Type “${a.subtype}” is compatible with “${prod.category}”` } : { level: 'BLOCK', text: `Type “${a.subtype}” cannot carry “${prod.category}”` });
  const pct = Math.round(((Number(b.qty) || 0) / a.capacity) * 100);
  if (pct > 100) res.push({ level: 'BLOCK', text: `Over capacity: ${b.qty} of ${a.capacity}` });
  else if (pct > cap) res.push({ level: 'WARN', text: `Capacity above ${cap}%. Check the load is secure` });
  const mins = route?.travel_min ?? 20;
  return { results: res, block: res.some((r) => r.level === 'BLOCK'), needsApproval: !!route?.needs_approval, capacityPct: pct, travelMin: mins,
           expectedAt: new Date(Date.now() + mins * 60000).toISOString(), asset: a };
}

export function movementRoutes(app: any, db: any) {
  // Screen 03: scan / find an asset and return its full card
  app.get('/api/assets/:id', async (req: any, reply: any) => {
    const id = String(req.params.id).trim().toUpperCase();
    const a = await one(db, 'SELECT * FROM assets WHERE id=$1 OR tag=$1', [id]);
    await db.query('INSERT INTO scans(asset_id,ok,method,by_user) VALUES($1,$2,$3,$4)', [a?.id ?? id, !!a, req.query.method || 'manual', req.query.by || null]);
    if (!a) return reply.code(404).send({ error: 'Asset not found' });
    const open = await one(db, `SELECT *, round(extract(epoch FROM now()-expected_at)/60)::int late_min FROM movements WHERE asset_id=$1 AND status='in_transit' ORDER BY id DESC LIMIT 1`, [a.id]);
    const last = await all(db, 'SELECT id,departed_at,from_area,to_area,kind,departed_by,status FROM movements WHERE asset_id=$1 ORDER BY id DESC LIMIT 5', [a.id]);
    const actions = a.status === 'in_transit' ? ['Confirm arrival', 'Report defect'] : a.status === 'in_use' ? ['Unload (empty)', 'Record departure', 'Report defect'] : READY.includes(a.status) ? ['Record departure', 'Verify load', 'Report defect'] : ['Report defect'];
    notify(['scans']);
    return { asset: a, open, last, actions };
  });
  app.get('/api/scans/recent', async () => ({
    recent: await all(db, `SELECT s.asset_id, s.ok, s.at, a.status, a.area_id FROM scans s LEFT JOIN assets a ON a.id=s.asset_id ORDER BY s.id DESC LIMIT 6`),
    today: await one(db, `SELECT count(*)::int total, count(*) FILTER (WHERE NOT ok)::int failed FROM scans WHERE at >= $1`, [startOfDay()]),
  }));

  // Screen 04: outbound
  app.get('/api/destinations', async () => all(db, `SELECT id,name,kind FROM areas WHERE kind<>'maintenance' AND id NOT IN ('KITTING','MAINT') ORDER BY sort`));
  app.get('/api/products', async () => all(db, 'SELECT * FROM products ORDER BY part_no'));
  app.post('/api/outbound/check', async (req: any) => { const { asset, ...r } = await checkRules(db, req.body, req.user); return r; });
  app.post('/api/outbound', async (req: any, reply: any) => {
    const b = req.body, c = await checkRules(db, b, req.user);
    if (c.block) return reply.code(422).send({ error: 'Blocked by plant rules', ...c, asset: undefined });
    const a = c.asset, wantApproval = c.needsApproval, st = wantApproval ? 'awaiting_approval' : 'in_transit';
    const m = await one(db, `INSERT INTO movements(asset_id,kind,from_area,to_area,to_detail,part_no,batch,qty,status,departed_at,expected_at,departed_by,rule_results)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [a.id, c.needsApproval ? 'external' : 'internal', a.area_id, b.to_area, b.to_detail || null, b.part_no || null, b.batch || null, Number(b.qty) || 0, st,
       wantApproval ? null : new Date(), c.expectedAt, who(req), JSON.stringify(c.results)]);
    if (!wantApproval) await depart(db, m);
    notify(['assets', 'movements']);
    return m;
  });
  app.post('/api/movements/:id/approve', async (req: any, reply: any) => {
    const m = await one(db, `UPDATE movements SET status='in_transit', departed_at=now(), approved_by=$2 WHERE id=$1 AND status='awaiting_approval' RETURNING *`, [req.params.id, who(req)]);
    if (!m) return reply.code(404).send({ error: 'Nothing to approve' });
    await depart(db, m); notify(['assets', 'movements']); return m;
  });
  app.get('/api/outbound/today', async () => {
    const rows = await all(db, `SELECT m.id, m.asset_id, m.to_area, m.expected_at, m.status, m.qty,
        CASE WHEN m.status='in_transit' AND m.expected_at < now() THEN 'overdue' ELSE m.status END shown
      FROM movements m WHERE m.departed_at >= $1 OR m.status IN ('awaiting_approval','draft') ORDER BY coalesce(m.departed_at, m.created_at) DESC LIMIT 30`, [startOfDay()]);
    const c = await one(db, `SELECT count(*) FILTER (WHERE departed_at IS NOT NULL)::int sent, count(*) FILTER (WHERE status='received')::int received,
        count(*) FILTER (WHERE status='in_transit' AND expected_at < now())::int overdue, count(*) FILTER (WHERE status='awaiting_approval')::int waiting
      FROM movements WHERE departed_at >= $1 OR status='awaiting_approval'`, [startOfDay()]);
    return { rows, ...c };
  });
}

async function depart(q: Q, m: any) {
  await q.query(`UPDATE assets SET status='in_transit', status_since=now(), last_move_at=now(), part_no=$2, batch=$3, load_qty=$4, updated_at=now() WHERE id=$1`, [m.asset_id, m.part_no, m.batch, m.qty]);
  await q.query(`INSERT INTO events(type,asset_id,by_user,payload) VALUES('departure',$1,$2,$3)`, [m.asset_id, m.departed_by, JSON.stringify({ to: m.to_area, qty: m.qty })]);
}
