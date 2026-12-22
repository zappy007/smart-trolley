import { initDb, all, one, Q } from './db.ts';
import { hashPin, DEMO } from './auth.ts';
import { pad, shiftInfo } from './util.ts';

let s = 42; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const ago = (h: number) => new Date(Date.now() - h * 3600e3);

const SETTINGS: Record<string, any> = {
  plant_name: 'Plant 01', qty_tolerance_pct: 2, qty_reject_pct: 10, capacity_warn_pct: 90, no_move_hours: 48, in_transit_limit: 60, health_target: '07:30', enforce_routes: true, enforce_compat: true, restrict_location: false,
  kanban_limits: { kitting: 15, transit: 70, in_use: 230, return: 20, repair: 12, acceptance: 6, hold: 4 },
  compat: { Kitting: ['Sub-assembly', 'Raw material'], 'WIP rack': ['Sub-assembly', 'Finished goods'], 'FG cart': ['Finished goods'], Bin: ['Sub-assembly', 'Raw material', 'Finished goods'] },
  sla_hours: { critical: 4, high: 8, medium: 24, low: 72 },
};
const CODES = [['RJ-Q01', 'Short quantity', 'Q', 'minor'], ['RJ-Q02', 'Excess quantity', 'Q', 'minor'], ['RJ-Q11', 'Batch / quality doubt', 'Q', 'major'], ['RJ-Q12', 'Visual quality doubtful', 'Q', 'major'],
  ['RJ-P01', 'Wrong part', 'P', 'major'], ['RJ-R01', 'Wrong destination', 'R', 'major'], ['RJ-T01', 'Wheel damaged', 'T', 'major'], ['RJ-T02', 'Brake not holding', 'T', 'critical'],
  ['RJ-T03', 'Frame bent / cracked', 'T', 'critical'], ['RJ-B01', 'Bin cracked', 'B', 'major'], ['RJ-B02', 'Dirty bin', 'B', 'minor'], ['RJ-L01', 'Label / tag unreadable', 'L', 'minor']];

/** Safe to run on every start: creates anything missing, never overwrites what the client has changed. */
export async function ensureRefData(q: Q) {
  await q.query(`INSERT INTO areas(id,name,kind,sort) VALUES('DISPATCH','Dispatch (outside)','external',99) ON CONFLICT DO NOTHING`);
  if (!(await q.query(`SELECT 1 FROM settings WHERE key='areas_init'`)).rows.length) {   // starter locations, added once, rename or extend via Data import
    for (const [i, a] of [['STORES', 'Stores'], ['KITTING', 'Kitting area'], ['PRODUCTION', 'Production'], ['ASSEMBLY', 'Assembly'], ['QUALITY', 'Quality'], ['FG', 'FG storage'], ['MAINT', 'Maintenance bay']].entries())
      await q.query('INSERT INTO areas(id,name,min_stock,sort) VALUES($1,$2,0,$3) ON CONFLICT DO NOTHING', [a[0], a[1], i]);
    await q.query(`INSERT INTO settings VALUES('areas_init','true') ON CONFLICT DO NOTHING`);
  }
  for (const [k, v] of Object.entries(SETTINGS)) await q.query('INSERT INTO settings VALUES($1,$2) ON CONFLICT DO NOTHING', [k, JSON.stringify(v)]);
  for (const [p, c] of [['P-4471', 'Sub-assembly'], ['P-3302', 'Finished goods'], ['P-2210', 'Raw material']]) await q.query(`UPDATE products SET category=$2 WHERE part_no=$1 AND category='Sub-assembly' AND $2<>'Sub-assembly'`, [p, c]);
  for (const c of CODES) await q.query('INSERT INTO rejection_codes VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', c);
  await q.query(`INSERT INTO routes(from_area,to_area,allowed,needs_approval,travel_min)
    SELECT f.id, t.id, TRUE, t.kind='external', 15 + (length(t.id) % 4) * 5 FROM areas f, areas t WHERE f.id<>t.id AND f.kind<>'external' ON CONFLICT DO NOTHING`);
  if (!(await one(q, 'SELECT 1 x FROM users LIMIT 1'))) {
    const users: [string, string, string][] = DEMO
      ? [['admin', 'Admin', 'admin'], ['supervisor', 'S. Mehta', 'supervisor'], ['operator', 'R. Kumar', 'operator'], ['repair', 'T. Brown', 'repair'], ['qc', 'L. Chen', 'qc']] : [['admin', 'Administrator', 'admin']];
    const pin = DEMO ? process.env.DEMO_PIN || '1234' : process.env.ADMIN_PIN || String(ri(100000, 999999));
    if (!DEMO && !process.env.ADMIN_PIN) console.log(`First start: admin login = admin / ${pin}  (change it in Settings)`);
    for (const [u, n, r] of users) await q.query('INSERT INTO users(username,name,role,pin_hash) VALUES($1,$2,$3,$4)', [u, n, r, hashPin(pin)]);
  }
}

async function ticket(q: Q, t: any) {
  const r = await one(q, `INSERT INTO tickets(asset_id,kind,pm_type,stage,priority,severity,ng_code,issue,reporter_name,assignee,waiting_parts,repair_notes,parts,rating,reopen_count,due_date,sla_due_at,created_at,assigned_at,started_at,repaired_at,closed_at,pm_minutes,parts_cost)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) RETURNING id`,
    [t.asset, t.kind, t.pm_type || null, t.stage, t.priority || 'medium', t.severity || null, t.code || null, t.issue, t.reporter || 'R. Kumar', t.assignee || null, !!t.waiting, t.notes || null, t.parts || null, t.rating ?? null, t.reopen || 0, t.due || null,
     t.sla || null, t.created, t.assigned || null, t.started || null, t.repaired || null, t.closed || null, t.mins || null, t.cost || null]);
  await q.query('INSERT INTO ticket_events(ticket_id,at,text,by_user) VALUES($1,$2,$3,$4)', [r.id, t.created, 'Reported: ' + t.issue, t.reporter || 'R. Kumar']);
  return r.id;
}

export async function seedData(db: Q) {
  for (const t of ['assets', 'movements', 'areas', 'products', 'routes', 'events', 'tickets', 'ticket_events', 'health_checks', 'health_sessions', 'health_not_found', 'scans', 'idempotency', 'ingest_events', 'uploads', 'rejection_codes'])
    await db.query(`DELETE FROM ${t}`);
  s = 42;
  const areas = [['STORES', 'Stores', 40], ['KITTING', 'Kitting area', 0], ['PRODUCTION', 'Production', 15], ['ASSEMBLY', 'Assembly', 12], ['QUALITY', 'Quality', 6], ['FG', 'FG storage', 10], ['MAINT', 'Maintenance bay', 0]];
  for (const [i, a] of areas.entries()) await db.query('INSERT INTO areas(id,name,min_stock,sort) VALUES($1,$2,$3,$4)', [a[0], a[1], a[2], i]);
  for (const p of [['P-4471', 'Bracket assembly', 'Sub-assembly'], ['P-3302', 'Gear housing', 'Finished goods'], ['P-2210', 'Fastener kit', 'Raw material']]) await db.query('INSERT INTO products(part_no,name,category) VALUES($1,$2,$3)', p);
  await ensureRefData(db);

  const dist: [string, number, string[]][] = [['available', 88, ['STORES', 'STORES', 'PRODUCTION', 'ASSEMBLY', 'QUALITY', 'FG']], ['kitting', 8, ['KITTING']], ['in_use', 200, ['PRODUCTION', 'ASSEMBLY', 'QUALITY', 'FG']],
    ['in_transit', 58, ['STORES']], ['returning', 10, ['PRODUCTION', 'ASSEMBLY']], ['ng', 11, ['FG', 'PRODUCTION', 'ASSEMBLY']], ['acceptance', 3, ['MAINT']], ['maintenance', 5, ['MAINT']], ['hold', 3, ['QUALITY']]];
  const sub = ['Kitting', 'WIP rack', 'FG cart']; let n = 0;
  const ins = async (status: string, area: string, active: boolean) => {
    n++; const bin = n % 6 === 0; const loaded = ['in_use', 'in_transit', 'hold', 'kitting'].includes(status);
    const mins = status === 'in_use' ? ri(0, 3000) : ri(0, 300), pmDays = ri(-3, 28);
    await db.query(`INSERT INTO assets(id,type,subtype,status,area_id,capacity,max_load_kg,tag,part_no,load_qty,pm_interval_days,last_move_at,status_since,next_pm_at,last_pm_at,active,model,supplier,part_group)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12,$13,$14,$15,$16,$17,$18)`,
      [`${bin ? 'BN' : 'TR'}-${pad(n)}`, bin ? 'bin' : 'trolley', bin ? 'Bin' : pick(sub), status, area, bin ? 40 : 12, bin ? 25 : 150, `E200-3412-${pad(n)}`, loaded ? pick(['P-4471', 'P-3302', 'P-2210']) : null,
       loaded ? ri(4, 11) : 0, pick([7, 30, 30, 30, 90]), new Date(Date.now() - mins * 60000), new Date(Date.now() + pmDays * 86400e3), new Date(Date.now() + (pmDays - 30) * 86400e3), active,
       bin ? 'PB-40' : 'TR-150', pick(['Linde', 'Wanzl', 'Utility Co']), bin ? 'Bin' : null]);
  };
  for (const [st, c, ar] of dist) for (let i = 0; i < c; i++) await ins(st, pick(ar), true);
  for (let i = 0; i < 34; i++) await ins('inactive', 'STORES', false);

  // movements: open (7 overdue) + history today
  const dest = ['ASSEMBLY', 'PRODUCTION', 'QUALITY', 'FG'];
  for (const [i, a] of (await all(db, `SELECT id FROM assets WHERE status='in_transit'`)).entries())
    await db.query(`INSERT INTO movements(asset_id,from_area,to_area,part_no,qty,status,departed_at,expected_at,departed_by) VALUES($1,'STORES',$2,'P-4471',8,'in_transit',$3,$4,'R. Kumar')`,
      [a.id, pick(dest), new Date(Date.now() - ri(5, 120) * 60000), new Date(Date.now() + (i < 7 ? -ri(10, 50) : ri(5, 45)) * 60000)]);
  for (const [i, a] of (await all(db, `SELECT id FROM assets WHERE status IN ('available','in_use') LIMIT 80`)).entries()) {
    const m = ri(20, 460), dep = new Date(Date.now() - m * 60000);
    await db.query(`INSERT INTO movements(asset_id,from_area,to_area,qty,status,departed_at,expected_at,received_at,judgement,departed_by,received_by) VALUES($1,'STORES',$2,8,$3,$4,$5,$6,$7,'R. Kumar','A. Singh')`,
      [a.id, pick(dest), i < 4 ? 'rejected' : 'received', dep, new Date(+dep + 30 * 60000), new Date(+dep + 36 * 60000), i < 4 ? 'reject' : 'accept']);
  }

  // tickets that match asset states
  const people = ['T. Brown', 'M. Rossi', 'K. Tanaka'], issues = [['RJ-T01', 'Wheel damaged', 'major'], ['RJ-T02', 'Brake not holding', 'critical'], ['RJ-B01', 'Bin cracked', 'major'], ['RJ-T03', 'Frame bent', 'critical'], ['RJ-L01', 'Tag unreadable', 'minor']];
  const sla = (sev: string, from: Date) => new Date(+from + ({ critical: 4, major: 8, minor: 24 } as any)[sev] * 3600e3);
  for (const [i, a] of (await all(db, `SELECT id FROM assets WHERE status='ng' ORDER BY id`)).entries()) {
    const [code, issue, sev] = pick(issues), created = ago(ri(1, 30)), stage = i < 3 ? 'reported' : i < 6 ? 'assigned' : 'in_repair';
    await ticket(db, { asset: a.id, kind: i % 4 === 3 ? 'breakdown' : 'ng', stage, code, issue, severity: sev, priority: sev === 'critical' ? 'critical' : sev === 'major' ? 'high' : 'medium', created, sla: sla(sev, created),
      assignee: stage === 'reported' ? null : pick(people), assigned: stage === 'reported' ? null : new Date(+created + 3600e3), started: stage === 'in_repair' ? new Date(+created + 2 * 3600e3) : null, waiting: i === 10 });
  }
  for (const a of await all(db, `SELECT id FROM assets WHERE status='acceptance'`)) {
    const created = ago(ri(8, 20)), rep = ago(ri(1, 3));
    await ticket(db, { asset: a.id, kind: 'ng', stage: 'awaiting_acceptance', code: 'RJ-T01', issue: 'Wheel damaged', severity: 'major', created, assignee: pick(people), assigned: created, started: created, repaired: rep, notes: 'Wheel replaced, brake tested', parts: 'Castor 125 mm x1', sla: sla('major', created) });
  }
  for (const [i, a] of (await all(db, `SELECT id, pm_interval_days d FROM assets WHERE status='maintenance'`)).entries()) {
    const due = new Date(Date.now() - 86400e3), st = i < 3 ? 'in_repair' : 'test';
    await ticket(db, { asset: a.id, kind: 'pm', pm_type: a.d >= 90 ? 'quarterly' : a.d <= 7 ? 'weekly' : 'monthly', stage: st, issue: 'Preventive maintenance', due: due.toISOString().slice(0, 10), created: ago(30), assignee: pick(people), started: ago(2), sla: new Date(+due + 86400e3) });
  }
  const active = await all(db, `SELECT id FROM assets WHERE active AND status IN ('available','in_use','returning') LIMIT 120`);
  for (let i = 0; i < 28; i++) {   // history for KPIs
    const [code, issue, sev] = pick(issues), created = ago(ri(24, 24 * 28)), rep = new Date(+created + ri(2, 26) * 3600e3), reopen = i % 9 === 0 ? 1 : 0;
    await ticket(db, { asset: pick(active).id, kind: i % 5 === 0 ? 'breakdown' : 'ng', stage: 'closed', code, issue, severity: sev, created, sla: sla(sev, created), assignee: pick(people), assigned: created, started: created, repaired: rep, closed: new Date(+rep + 3600e3), rating: ri(3, 5), reopen, notes: 'Repaired and tested', parts: 'Castor x1' });
  }
  const now = new Date();
  for (let i = 0; i < 70; i++) {   // PM history across this month and last
    const back = rnd() < 0.5, d = new Date(now.getFullYear(), now.getMonth() - (back ? 1 : 0), ri(1, back ? 28 : Math.max(1, now.getDate()))), late = rnd() < 0.12;
    if (!back && d > now) d.setDate(1);
    await ticket(db, { asset: pick(active).id, kind: 'pm', pm_type: pick(['monthly', 'monthly', 'weekly', 'quarterly']), stage: 'closed', issue: 'Preventive maintenance', due: d.toISOString().slice(0, 10), created: new Date(+d - 5 * 86400e3),
      assignee: pick(people), started: d, closed: new Date(+d + (late ? 3 : 0) * 86400e3 + 4 * 3600e3), mins: ri(20, 75), cost: pick([0, 0, 12, 25, 40]), sla: new Date(+d + 86400e3), notes: 'Checked wheels, brakes, frame; lubricated' });
  }

  // today's shift health checks: ~66% done
  const { date, shift } = shiftInfo();
  const scope = await all(db, `SELECT id, area_id FROM assets WHERE active AND status NOT IN ('in_transit','ng','maintenance','acceptance')`);
  let ngMinor = 0;
  for (const a of scope) {
    if (rnd() > 0.66) continue; const ng = ngMinor < 4 && rnd() < 0.03; if (ng) ngMinor++;
    const at = ago(ri(1, 150) / 60);
    await db.query(`INSERT INTO health_checks(asset_id,shift_date,shift,area_id,result,severity,items,ng_code,by_user,at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'R. Kumar',$9)`,
      [a.id, date, shift, a.area_id, ng ? 'NG' : 'OK', ng ? 'minor' : null, JSON.stringify(ng ? { wheels: false } : {}), ng ? 'RJ-L01' : null, at]);
    await db.query('UPDATE assets SET last_check_at=$2, last_check_result=$3 WHERE id=$1', [a.id, at, ng ? 'NG' : 'OK']);
    if (ng) await ticket(db, { asset: a.id, kind: 'ng', stage: 'reported', code: 'RJ-L01', issue: 'Tag unreadable (daily check)', severity: 'minor', priority: 'low', created: at, sla: sla('minor', at), reporter: 'R. Kumar' });
  }
  await db.query('INSERT INTO health_sessions(shift_date,shift) VALUES($1,$2) ON CONFLICT DO NOTHING', [date, shift]);
}

export async function seed(force = false) {
  const db = await initDb();
  await ensureRefData(db);
  // Demo data only on a brand-new install (never over real data). SEED_DEMO=0 starts completely empty for production.
  const fresh = !(await one(db, `SELECT 1 x FROM settings WHERE key='seeded'`)) && !(await one(db, 'SELECT 1 x FROM assets LIMIT 1'));
  if (force || (fresh && process.env.SEED_DEMO !== '0')) await seedData(db);
  if (fresh || force) await db.query(`INSERT INTO settings VALUES('seeded','true') ON CONFLICT DO NOTHING`);
  return db;
}
if (process.argv[1].endsWith('seed.ts')) { const db = await seed(true); console.log('seeded', (await one(db, 'SELECT count(*)::int c FROM assets')).c, 'assets'); await db.close(); }
