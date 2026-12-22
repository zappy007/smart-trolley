import { all, one } from './db.ts';
import { notify } from './bus.ts';
import { num } from './util.ts';

const NUMS = ['qty_tolerance_pct', 'qty_reject_pct', 'capacity_warn_pct', 'no_move_hours', 'in_transit_limit'], OBJS = ['kanban_limits', 'compat', 'sla_hours'], BOOLS = ['enforce_routes', 'enforce_compat', 'restrict_location'];
export async function getSettings(q: any) { return Object.fromEntries((await all(q, 'SELECT key,value FROM settings')).map((r) => [r.key, r.value])); }

export function settingsRoutes(app: any, db: any) {
  app.get('/api/settings', async () => getSettings(db));
  app.put('/api/settings', async (req: any, reply: any) => {
    const b = req.body || {};
    for (const [k, v] of Object.entries(b)) {
      if (NUMS.includes(k) && !(Number.isFinite(Number(v)) && Number(v) >= 0)) return reply.code(422).send({ error: `${k} must be a number ≥ 0` });
      if (k === 'health_target' && !/^\d\d:\d\d$/.test(String(v))) return reply.code(422).send({ error: 'health_target must be HH:MM' });
      if (OBJS.includes(k) && (typeof v !== 'object' || !v)) return reply.code(422).send({ error: `${k} must be an object` });
      if (BOOLS.includes(k) && typeof v !== 'boolean') return reply.code(422).send({ error: `${k} must be true or false` });
      if (![...NUMS, ...OBJS, ...BOOLS, 'health_target', 'plant_name'].includes(k)) return reply.code(422).send({ error: `Unknown setting ${k}` });
      await db.query('INSERT INTO settings VALUES($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2', [k, JSON.stringify(NUMS.includes(k) ? num(v) : v)]);
    }
    notify(['settings']); return getSettings(db);
  });
  app.get('/api/routes', async () => all(db, `SELECT r.*, f.name from_name, t.name to_name FROM routes r JOIN areas f ON f.id=r.from_area JOIN areas t ON t.id=r.to_area ORDER BY f.sort, t.sort`));
  app.put('/api/routes', async (req: any, reply: any) => {
    const b = req.body || {}; if (!(await one(db, 'SELECT 1 x FROM routes WHERE from_area=$1 AND to_area=$2', [b.from_area, b.to_area]))) return reply.code(404).send({ error: 'Unknown route' });
    await db.query('UPDATE routes SET allowed=$3, needs_approval=$4, travel_min=$5 WHERE from_area=$1 AND to_area=$2', [b.from_area, b.to_area, !!b.allowed, !!b.needs_approval, Math.max(1, num(b.travel_min, 20))]); notify(['settings']); return { ok: true };
  });
  app.post('/api/rejection-codes', async (req: any, reply: any) => {
    const b = req.body || {}; if (!/^RJ-[A-Z]\d{2}$/.test(b.code || '') || !b.label) return reply.code(422).send({ error: 'Code format RJ-X00 and a label are required' });
    await db.query('INSERT INTO rejection_codes VALUES($1,$2,$3,$4) ON CONFLICT (code) DO UPDATE SET label=$2, kind=$3, severity=$4', [b.code, b.label, b.code[3], b.severity || 'minor']); return { ok: true };
  });
}
