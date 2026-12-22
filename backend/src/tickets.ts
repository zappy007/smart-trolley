import { all, one, Q } from './db.ts';
import { notify } from './bus.ts';
import { who, num } from './util.ts';

const PRI: Record<string, string> = { critical: 'critical', major: 'high', minor: 'low' };
const slaHours = async (q: Q, p: string) => ({ critical: 4, high: 8, medium: 24, low: 72, ...((await one(q, `SELECT value FROM settings WHERE key='sla_hours'`))?.value || {}) } as any)[p] || 24;
const addEvent = (q: Q, id: number, text: string, by: string) => q.query('INSERT INTO ticket_events(ticket_id,text,by_user) VALUES($1,$2,$3)', [id, text, by]);

/** Report a defect. Major/critical (and breakdowns) take the asset out of service immediately. */
export async function createTicket(q: Q, b: any, by: string) {
  const a = await one(q, 'SELECT id,status FROM assets WHERE id=$1', [b.asset_id]); if (!a) return { error: 'Unknown asset', code: 404 };
  const open = await one(q, `SELECT id FROM tickets WHERE asset_id=$1 AND kind<>'pm' AND stage<>'closed'`, [a.id]);
  if (open) return { error: `Already has open ticket MT-${1000 + open.id}`, code: 409, id: open.id };
  if (a.status === 'in_transit') return { error: 'Receive the asset first (it is in transit)', code: 409 };
  const sev = ['minor', 'major', 'critical'].includes(b.severity) ? b.severity : 'minor', kind = b.kind === 'breakdown' ? 'breakdown' : 'ng', pri = kind === 'breakdown' ? 'critical' : PRI[sev];
  const t = await one(q, `INSERT INTO tickets(asset_id,kind,stage,priority,severity,ng_code,issue,reporter_name,sla_due_at) VALUES($1,$2,'reported',$3,$4,$5,$6,$7,$8) RETURNING *`,
    [a.id, kind, pri, sev, b.ng_code || null, b.issue || b.ng_code || 'Defect reported', by, new Date(Date.now() + (await slaHours(q, pri)) * 3600e3)]);
  await addEvent(q, t.id, `Reported (${sev}): ${t.issue}`, by);
  if (sev !== 'minor' || kind === 'breakdown') await q.query(`UPDATE assets SET status='ng', status_since=now(), updated_at=now() WHERE id=$1`, [a.id]);
  return t;
}

export async function generatePm(q: Q) {
  const r = await q.query(`INSERT INTO tickets(asset_id,kind,pm_type,stage,priority,issue,due_date,sla_due_at,reporter_name)
    SELECT a.id,'pm', CASE WHEN a.pm_interval_days<=7 THEN 'weekly' WHEN a.pm_interval_days>=90 THEN 'quarterly' ELSE 'monthly' END,'scheduled','medium','Preventive maintenance', a.next_pm_at::date, a.next_pm_at + interval '1 day','System'
    FROM assets a WHERE a.active AND a.next_pm_at < now() + interval '7 days' AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.asset_id=a.id AND t.kind='pm' AND t.stage<>'closed')`);
  if (r.rowCount) notify(['tickets']); return r.rowCount || 0;
}

const FLOW: Record<string, Record<string, [string, string]>> = {   // action -> [from stage, to stage]
  ng: { assign: ['reported', 'assigned'], start: ['assigned', 'in_repair'], repaired: ['in_repair', 'awaiting_acceptance'], accept: ['awaiting_acceptance', 'closed'], reopen: ['awaiting_acceptance', 'in_repair'] },
  pm: { start: ['scheduled', 'in_repair'], test: ['in_repair', 'test'], release: ['test', 'qa_release'], close: ['qa_release', 'closed'] },
};
FLOW.breakdown = FLOW.ng;

export function ticketRoutes(app: any, db: any) {
  const kinds = (k?: string) => (k === 'pm' ? ['pm'] : k === 'ng' ? ['ng', 'breakdown'] : ['ng', 'breakdown', 'pm']);
  app.get('/api/tickets', async (req: any) => {
    const { kind, stage = null, open = null, assignee = null } = req.query;
    return all(db, `SELECT t.id,'MT-'||(1000+t.id) code,t.asset_id,t.kind,t.pm_type,t.stage,t.priority,t.severity,t.ng_code,t.issue,t.assignee,t.waiting_parts,t.due_date,t.sla_due_at,t.created_at,t.repaired_at,t.closed_at,t.rating,t.reopen_count,
        a.area_id,a.subtype, (t.stage<>'closed' AND t.sla_due_at < now()) breached, round(extract(epoch FROM now()-t.created_at)/3600)::int age_h
      FROM tickets t JOIN assets a ON a.id=t.asset_id WHERE t.kind = ANY($1) AND ($2::text IS NULL OR t.stage=$2) AND ($3::text IS NULL OR t.stage<>'closed') AND ($4::text IS NULL OR t.assignee=$4)
      ORDER BY (t.stage='closed'), CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.created_at DESC LIMIT 200`, [kinds(kind), stage, open, assignee]);
  });
  app.get('/api/tickets/summary', async (req: any) => {
    const k = kinds(req.query.kind), by = await all(db, `SELECT stage, count(*)::int c FROM tickets WHERE kind=ANY($1) AND (stage<>'closed' OR closed_at > now() - interval '7 days') GROUP BY stage`, [k]);
    const kpi = await one(db, `SELECT count(*) FILTER (WHERE stage<>'closed')::int open, count(*) FILTER (WHERE stage<>'closed' AND sla_due_at < now())::int breached,
        coalesce(round(avg(extract(epoch FROM repaired_at-created_at)/3600) FILTER (WHERE stage='closed' AND closed_at > now()-interval '30 days')::numeric,1),0) mttr_h,
        coalesce(round((count(*) FILTER (WHERE stage='closed' AND reopen_count=0 AND closed_at > now()-interval '30 days')*100.0/NULLIF(count(*) FILTER (WHERE stage='closed' AND closed_at > now()-interval '30 days'),0))::numeric),0) ftf_pct,
        coalesce(round(avg(rating) FILTER (WHERE stage='closed' AND closed_at > now()-interval '30 days')::numeric,1),0) rating,
        count(*) FILTER (WHERE created_at >= date_trunc('day',now()))::int reported_today, count(*) FILTER (WHERE closed_at >= date_trunc('day',now()))::int closed_today,
        count(*) FILTER (WHERE waiting_parts AND stage<>'closed')::int waiting_parts FROM tickets WHERE kind=ANY($1)`, [k]);
    return { byStage: Object.fromEntries(by.map((r) => [r.stage, r.c])), ...kpi };
  });
  app.get('/api/tickets/:id', async (req: any, reply: any) => {
    const t = await one(db, `SELECT t.*,'MT-'||(1000+t.id) code, a.area_id, a.subtype, a.status asset_status FROM tickets t JOIN assets a ON a.id=t.asset_id WHERE t.id=$1`, [req.params.id]);
    if (!t) return reply.code(404).send({ error: 'Not found' });
    return { ...t, events: await all(db, 'SELECT at,text,by_user FROM ticket_events WHERE ticket_id=$1 ORDER BY at,id', [t.id]) };
  });
  app.post('/api/tickets', async (req: any, reply: any) => {
    const r: any = await createTicket(db, req.body || {}, who(req)); if (r.error) return reply.code(r.code).send(r);
    notify(['tickets', 'assets']); return r;
  });
  app.post('/api/tickets/:id/waiting', async (req: any) => {
    await db.query('UPDATE tickets SET waiting_parts=$2 WHERE id=$1', [req.params.id, !!req.body?.waiting]); await addEvent(db, Number(req.params.id), req.body?.waiting ? 'Waiting for spare parts' : 'Parts arrived', who(req)); notify(['tickets']); return { ok: true };
  });
  app.post('/api/tickets/:id/:action', async (req: any, reply: any) => {
    const { id, action } = req.params, b = req.body || {}, by = who(req), t = await one(db, 'SELECT * FROM tickets WHERE id=$1', [id]);
    if (!t) return reply.code(404).send({ error: 'Not found' });
    const step = FLOW[t.kind]?.[action]; if (!step) return reply.code(404).send({ error: 'Unknown action for this ticket type' });
    if (t.stage !== step[0]) return reply.code(409).send({ error: `Ticket is “${t.stage}”, expected “${step[0]}”` });
    const a = await one(db, 'SELECT id,status,pm_interval_days FROM assets WHERE id=$1', [t.asset_id]);
    if (action === 'assign' && !b.assignee) return reply.code(422).send({ error: 'Choose who repairs it' });
    if (action === 'repaired' && !(b.notes || '').trim()) return reply.code(422).send({ error: 'Describe the repair' });
    if (action === 'reopen' && !(b.reason || '').trim()) return reply.code(422).send({ error: 'Give a reason for reopening' });
    if (t.kind === 'pm' && action === 'start' && ['in_transit', 'in_use', 'kitting'].includes(a.status)) return reply.code(409).send({ error: `Asset is ${a.status.replace('_', ' ')}. Empty and return it first.` });
    const sets: string[] = ['stage=$2'], v: any[] = [id, step[1]], put = (c: string, x: any) => { v.push(x); sets.push(`${c}=$${v.length}`); };
    let msg = '';
    if (action === 'assign') { put('assignee', b.assignee); put('assigned_at', new Date()); msg = 'Assigned to ' + b.assignee; }
    if (action === 'start') { put('started_at', new Date()); if (!t.assignee) put('assignee', by); msg = 'Work started'; }
    if (action === 'repaired') { put('repair_notes', b.notes); put('parts', b.parts || null); put('tests', b.tests || null); put('repaired_at', new Date()); msg = 'Repaired: ' + b.notes; }
    if (action === 'accept') { put('rating', num(b.rating, 5)); put('closed_at', new Date()); msg = `Accepted, rating ${num(b.rating, 5)}/5`; }
    if (action === 'reopen') { put('reopen_reason', b.reason); sets.push('reopen_count=reopen_count+1'); msg = 'Reopened: ' + b.reason; }
    if (action === 'test') msg = 'Function test'; if (action === 'release') msg = 'QA release'; 
    if (action === 'close') { put('closed_at', new Date()); put('pm_minutes', num(b.minutes, 30)); put('findings', b.findings || null); put('parts_cost', num(b.cost, 0)); msg = 'PM completed'; }
    await db.tx(async (tx: Q) => {
      await tx.query(`UPDATE tickets SET ${sets.join(',')} WHERE id=$1`, v); await addEvent(tx, t.id, msg, by);
      const st = step[1];
      if (t.kind === 'pm' && action === 'start') await tx.query(`UPDATE assets SET status='maintenance', area_id='MAINT', status_since=now(), updated_at=now() WHERE id=$1`, [a.id]);
      else if (action === 'repaired') await tx.query(`UPDATE assets SET status='acceptance', status_since=now(), updated_at=now() WHERE id=$1`, [a.id]);
      else if (action === 'reopen') await tx.query(`UPDATE assets SET status='ng', status_since=now(), updated_at=now() WHERE id=$1`, [a.id]);
      else if (st === 'closed') await tx.query(`UPDATE assets SET status='available', area_id=CASE WHEN area_id='MAINT' THEN 'STORES' ELSE area_id END, status_since=now(), last_move_at=now(), updated_at=now(),
          last_pm_at=CASE WHEN $2='pm' THEN now() ELSE last_pm_at END, next_pm_at=CASE WHEN $2='pm' THEN now()+(pm_interval_days||' days')::interval ELSE next_pm_at END WHERE id=$1`, [a.id, t.kind]);
    });
    notify(['tickets', 'assets']); return { ok: true, stage: step[1] };
  });
  app.get('/api/pm/schedule', async (req: any) => {
    const days = Math.min(num(req.query.days, 30), 120);
    const rows = await all(db, `SELECT a.id,a.subtype,a.area_id,a.next_pm_at,a.status, t.id ticket_id, t.stage, a.pm_interval_days,
        CASE WHEN a.next_pm_at < now() THEN 'overdue' WHEN a.next_pm_at < now()+interval '7 days' THEN 'due_week' ELSE 'upcoming' END state
      FROM assets a LEFT JOIN tickets t ON t.asset_id=a.id AND t.kind='pm' AND t.stage<>'closed' WHERE a.active AND a.next_pm_at < now() + ($1||' days')::interval ORDER BY a.next_pm_at LIMIT 200`, [days]);
    return { rows, overdue: rows.filter((r) => r.state === 'overdue').length, due_week: rows.filter((r) => r.state === 'due_week').length, upcoming: rows.filter((r) => r.state === 'upcoming').length };
  });
  app.post('/api/pm/generate', async () => ({ created: await generatePm(db) }));
}
