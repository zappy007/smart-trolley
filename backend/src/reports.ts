import * as XLSX from 'xlsx';
import { all } from './db.ts';

const ymd = (d: any) => (d ? new Date(d).toISOString().slice(0, 10) : '');
async function pmReport(db: any, month: string) {
  const [y, m] = month.split('-').map(Number), from = new Date(Date.UTC(y, m - 1, 1)), to = new Date(Date.UTC(y, m, 1)), today = new Date();
  const rows = await all(db, `SELECT t.id,'MT-'||(1000+t.id) code,t.asset_id,t.pm_type,t.stage,t.due_date,t.closed_at,t.assignee,t.pm_minutes,t.parts_cost,t.findings,a.area_id,a.subtype
    FROM tickets t JOIN assets a ON a.id=t.asset_id WHERE t.kind='pm' AND t.due_date >= $1 AND t.due_date < $2 ORDER BY t.due_date, t.asset_id`, [ymd(from), ymd(to)]);
  const done = rows.filter((r) => r.stage === 'closed'), onTime = done.filter((r) => new Date(r.closed_at) <= new Date(+new Date(r.due_date) + 86400e3 * 1.99));
  const overdue = rows.filter((r) => r.stage !== 'closed' && new Date(r.due_date) < today);
  const areas = [...new Set(rows.map((r) => r.area_id))].sort().map((a) => {
    const x = rows.filter((r) => r.area_id === a), d = x.filter((r) => r.stage === 'closed');
    return { area: a, scheduled: x.length, completed: d.length, completion_pct: x.length ? Math.round((d.length * 100) / x.length) : 0, overdue: x.filter((r) => r.stage !== 'closed' && new Date(r.due_date) < today).length };
  });
  return { month, kpi: { scheduled: rows.length, completed: done.length, completion_pct: rows.length ? Math.round((done.length * 100) / rows.length) : 0, on_time_pct: done.length ? Math.round((onTime.length * 100) / done.length) : 0, overdue: overdue.length,
    avg_minutes: done.length ? Math.round(done.reduce((s, r) => s + (r.pm_minutes || 0), 0) / done.length) : 0, parts_cost: done.reduce((s, r) => s + Number(r.parts_cost || 0), 0) }, areas, tasks: rows.map((r) => ({ ...r, due_date: ymd(r.due_date) })) };
}
const DATASETS: Record<string, (db: any, q: any) => Promise<any[]>> = {
  assets: (db) => all(db, 'SELECT id,type,subtype,status,area_id,capacity,load_qty,part_no,tag,model,supplier,cost_centre,purchase_date,pm_interval_days,last_pm_at,next_pm_at,last_move_at,active FROM assets ORDER BY id LIMIT 100000'),
  movements: (db) => all(db, `SELECT id,asset_id,kind,from_area,to_area,part_no,batch,qty,counted_qty,status,judgement,code,departed_at,expected_at,received_at,departed_by,received_by,remarks FROM movements WHERE created_at > now()-interval '90 days' ORDER BY id DESC LIMIT 100000`),
  tickets: (db) => all(db, `SELECT 'MT-'||(1000+id) ticket,asset_id,kind,pm_type,stage,priority,severity,ng_code,issue,assignee,created_at,repaired_at,closed_at,rating,reopen_count FROM tickets WHERE created_at > now()-interval '180 days' ORDER BY id DESC LIMIT 100000`),
  health: (db) => all(db, `SELECT shift_date,shift,asset_id,area_id,result,severity,ng_code,note,by_user,at FROM health_checks WHERE at > now()-interval '90 days' ORDER BY id DESC LIMIT 100000`),
  pm: async (db, q) => (await pmReport(db, q.month || new Date().toISOString().slice(0, 7))).tasks,
};

export function reportRoutes(app: any, db: any) {
  app.get('/api/reports/pm', async (req: any) => pmReport(db, /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : new Date().toISOString().slice(0, 7)));
  app.get('/api/export/:dataset', async (req: any, reply: any) => {
    const f = DATASETS[req.params.dataset]; if (!f) return reply.code(404).send({ error: 'Unknown dataset' });
    const rows = await f(db, req.query), fmt = req.query.format === 'csv' ? 'csv' : 'xlsx', ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{}]);
    const name = `smart-trolley-${req.params.dataset}-${new Date().toISOString().slice(0, 10)}.${fmt}`;
    reply.header('content-disposition', `attachment; filename="${name}"`);
    if (fmt === 'csv') return reply.type('text/csv').send(XLSX.utils.sheet_to_csv(ws));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, req.params.dataset);
    return reply.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  });
}
