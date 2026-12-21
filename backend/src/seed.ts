import { initDb, all, one, Q } from './db.ts';

// deterministic RNG so the demo data is the same every run
let s = 42; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const pad = (n: number, w = 4) => String(n).padStart(w, '0');

export async function seed(force = false) {
  const db = await initDb();
  if (!force && (await one(db, 'SELECT 1 AS x FROM areas LIMIT 1'))) return db;
  for (const t of ['assets','movements','areas','products','settings','routes','events']) await db.query(`DELETE FROM ${t}`);

  const areas = [['STORES','Stores',40],['KITTING','Kitting area',0],['PRODUCTION','Production',15],['ASSEMBLY','Assembly',12],['QUALITY','Quality',6],['FG','FG storage',10],['MAINT','Maintenance bay',0]];
  for (const [i, a] of areas.entries()) await db.query('INSERT INTO areas(id,name,min_stock,sort) VALUES($1,$2,$3,$4)', [a[0], a[1], a[2], i]);
  for (const p of [['P-4471','Bracket assembly'],['P-3302','Gear housing'],['P-2210','Fastener kit']])
    await db.query('INSERT INTO products(part_no,name) VALUES($1,$2)', p);
  const settings: Record<string, any> = { in_transit_limit: 60, capacity_warn_pct: 90, qty_tolerance_pct: 2, qty_reject_pct: 10, no_move_hours: 48, health_target: '07:30' };
  for (const [k, v] of Object.entries(settings)) await db.query('INSERT INTO settings VALUES($1,$2)', [k, JSON.stringify(v)]);

  // 420 assets: 386 active, 34 inactive. Mix chosen to resemble the design's sample numbers.
  const dist: [string, number, string[]][] = [
    ['available', 96, ['STORES','STORES','PRODUCTION','ASSEMBLY','QUALITY','FG']],
    ['in_use', 214, ['PRODUCTION','ASSEMBLY','QUALITY','FG']],
    ['in_transit', 58, ['STORES']], ['ng', 13, ['FG','PRODUCTION']], ['maintenance', 5, ['MAINT']],
  ];
  let n = 0;
  const sub = ['Kitting', 'WIP rack', 'FG cart'];
  const ins = async (status: string, area: string, active: boolean) => {
    n++; const bin = n % 6 === 0;
    const id = bin ? `BN-${pad(n)}` : `TR-${pad(n)}`;
    const mins = status === 'in_use' ? Math.floor(rnd() * 3000) : Math.floor(rnd() * 300);
    await db.query(
      `INSERT INTO assets(id,type,subtype,status,area_id,capacity,max_load_kg,tag,part_no,load_qty,pm_interval_days,last_move_at,status_since,next_pm_at,last_pm_at,active)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,30, now()-($11||' minutes')::interval, now()-($11||' minutes')::interval,
              now()+($12||' days')::interval, now()-(30-$12::int||' days')::interval, $13)`,
      [id, bin ? 'bin' : 'trolley', bin ? 'Bin' : pick(sub), status, area, bin ? 40 : 12, bin ? 25 : 150, `E200-3412-${pad(n)}`,
       ['in_use','in_transit'].includes(status) ? pick(['P-4471','P-3302','P-2210']) : null,
       ['in_use','in_transit'].includes(status) ? 4 + Math.floor(rnd() * 8) : 0, mins, Math.floor(rnd() * 28) - 2, active]);
  };
  for (const [st, c, ar] of dist) for (let i = 0; i < c; i++) await ins(st, pick(ar), true);
  for (let i = 0; i < 34; i++) await ins('inactive', 'STORES', false);
  // movements: one open movement per in-transit asset (7 overdue) + received history today
  const tr = await all(db, `SELECT id, area_id FROM assets WHERE status='in_transit'`);
  const dest = ['ASSEMBLY','PRODUCTION','QUALITY','FG'];
  for (const [i, a] of tr.entries()) {
    const ago = 5 + Math.floor(rnd() * 120), over = i < 7;
    await db.query(`INSERT INTO movements(asset_id,from_area,to_area,part_no,qty,status,departed_at,expected_at,departed_by)
      VALUES($1,'STORES',$2,'P-4471',8,'in_transit', now()-($3||' minutes')::interval, now()+(($4)||' minutes')::interval,'R. Kumar')`,
      [a.id, pick(dest), ago, over ? -(10 + Math.floor(rnd() * 40)) : 5 + Math.floor(rnd() * 40)]);
  }
  const ids = (await all(db, `SELECT id FROM assets WHERE status IN ('available','in_use') LIMIT 80`)).map((r) => r.id);
  for (const [i, id] of ids.entries()) {
    const ago = 20 + Math.floor(rnd() * 460), rej = i < 4;
    await db.query(`INSERT INTO movements(asset_id,from_area,to_area,qty,status,departed_at,expected_at,received_at,judgement,departed_by)
      VALUES($1,'STORES',$2,8,$3, now()-($4||' minutes')::interval, now()-($4||' minutes')::interval+interval '30 minutes',
             now()-($4||' minutes')::interval+interval '36 minutes',$5,'R. Kumar')`,
      [id, pick(dest), rej ? 'rejected' : 'received', ago, rej ? 'reject' : 'accept']);
  }
  return db;
}

if (process.argv[1].endsWith('seed.ts')) { const db = await seed(true); console.log('seeded', (await one(db, 'SELECT count(*)::int c FROM assets')).c, 'assets'); await db.close(); }

/** Safe to run on every start (also upgrades an already-deployed database). */
export async function ensureRefData(q: Q) {
  await q.query(`INSERT INTO areas(id,name,kind,sort) VALUES('DISPATCH','Dispatch (outside)','external',99) ON CONFLICT DO NOTHING`);
  for (const [p, c] of [['P-4471','Sub-assembly'],['P-3302','Finished goods'],['P-2210','Raw material']]) await q.query('UPDATE products SET category=$2 WHERE part_no=$1', [p, c]);
  await q.query(`INSERT INTO routes(from_area,to_area,allowed,needs_approval,travel_min)
    SELECT f.id, t.id, TRUE, t.kind='external', 15 + (length(t.id) % 4) * 5 FROM areas f, areas t
    WHERE f.id<>t.id AND f.kind<>'external' ON CONFLICT DO NOTHING`);
  for (const [c, l, k, v] of [['RJ-Q01','Short quantity','Q','minor'],['RJ-Q02','Excess quantity','Q','minor'],['RJ-Q11','Batch / quality doubt','Q','major'],['RJ-Q12','Visual quality doubtful','Q','major'],
      ['RJ-P01','Wrong part','P','major'],['RJ-R01','Wrong destination','R','major'],['RJ-T01','Wheel damaged','T','major'],['RJ-T02','Brake not holding','T','critical'],['RJ-B01','Bin cracked','B','major'],['RJ-B02','Dirty bin','B','minor']])
    await q.query('INSERT INTO rejection_codes VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [c, l, k, v]);
  await q.query(`UPDATE routes SET allowed=FALSE WHERE from_area='STORES' AND to_area='FG'`);
}
