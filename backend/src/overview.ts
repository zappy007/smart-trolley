import { all, one, Q } from './db.ts';
import { shiftInfo } from './util.ts';

/** Screen 01 — everything on the Overview page in ONE round trip (few indexed GROUP BYs). */
export async function overview(q: Q) {
  const st = await all(q, `SELECT status, count(*)::int c FROM assets WHERE active GROUP BY status`);
  const by = Object.fromEntries(st.map((r) => [r.status, r.c]));
  const total = await one(q, `SELECT count(*)::int total, count(*) FILTER (WHERE active)::int active FROM assets`);
  const overdue = await one(q, `SELECT count(*)::int c FROM movements WHERE status='in_transit' AND expected_at < now()`);
  const hrs = Number((await one(q, `SELECT value FROM settings WHERE key='no_move_hours'`))?.value ?? 48);
  const stale = await one(q, `SELECT count(*)::int c FROM assets WHERE active AND status IN ('in_use','available') AND last_move_at < now() - ($1||' hours')::interval`, [hrs]);
  const { date, shift } = shiftInfo();
  const hc = await one(q, `SELECT count(a.id)::int total, count(h.id)::int done FROM assets a LEFT JOIN health_checks h ON h.asset_id=a.id AND h.shift_date=$1 AND h.shift=$2 WHERE a.active AND a.status NOT IN ('in_transit','ng','maintenance','acceptance')`, [date, shift]);
  const tk = await one(q, `SELECT count(*) FILTER (WHERE kind<>'pm' AND stage<>'closed')::int open_ng, count(*) FILTER (WHERE kind<>'pm' AND stage<>'closed' AND sla_due_at<now())::int breached,
      count(*) FILTER (WHERE kind='pm' AND stage<>'closed' AND due_date<current_date)::int pm_overdue FROM tickets`);
  const areaLoaded = await all(q, `SELECT area_id, count(*) FILTER (WHERE status='in_use')::int loaded FROM assets WHERE active GROUP BY area_id`);
  const stock = await all(q, `SELECT a.id, a.name, a.min_stock minimum, count(s.id) FILTER (WHERE s.status='available')::int available
                              FROM areas a LEFT JOIN assets s ON s.area_id=a.id AND s.active GROUP BY a.id,a.name,a.min_stock,a.sort ORDER BY a.sort`);
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const mv = await one(q, `SELECT count(*)::int requested, count(*) FILTER (WHERE received_at IS NOT NULL)::int received,
      count(*) FILTER (WHERE status='rejected')::int rejected,
      coalesce(round((avg(extract(epoch FROM received_at-departed_at))/3600)::numeric,1),0) req_to_receipt
      FROM movements WHERE departed_at >= $1`, [day]);
  const hourly = await all(q, `SELECT to_char(date_trunc('hour',departed_at),'HH24') h, count(*)::int requested,
      count(*) FILTER (WHERE received_at IS NOT NULL)::int received FROM movements
      WHERE departed_at > now() - interval '8 hours' GROUP BY 1 ORDER BY 1`);
  const late = await all(q, `SELECT asset_id, from_area, to_area, round(extract(epoch FROM now()-expected_at)/60)::int mins
      FROM movements WHERE status='in_transit' AND expected_at < now() ORDER BY expected_at LIMIT 5`);
  const low = stock.filter((r) => r.minimum > 0 && r.available < r.minimum);
  const actions = [
    ...late.map((m) => ({ tag: 'OVERDUE', title: m.asset_id, text: `${m.from_area} → ${m.to_area} · +${m.mins} min`, button: 'Scan', go: 'scan' })),
    ...(by.hold ? [{ tag: 'QC HOLD', title: `${by.hold} load(s) on hold`, text: 'Waiting for a QC decision', button: 'Review', go: 'kanban' }] : []),
    ...(tk.breached ? [{ tag: 'SLA', title: `${tk.breached} repair ticket(s) past SLA`, text: `${tk.open_ng} open in total`, button: 'Open', go: 'ng' }] : []),
    ...(by.acceptance ? [{ tag: 'ACCEPT', title: `${by.acceptance} repaired asset(s)`, text: 'Waiting for user acceptance', button: 'Accept', go: 'ng' }] : []),
    ...low.map((a) => ({ tag: 'LOW STOCK', title: a.name, text: `${a.available} available, minimum ${a.minimum}`, button: 'Send', go: 'move' })),
  ];
  return {
    movement: { ...mv, hourly }, actions: actions.slice(0, 12),
    ops: { hold: by.hold || 0, acceptance: by.acceptance || 0, open_ng: tk.open_ng, breached: tk.breached, pm_overdue: tk.pm_overdue, health: hc, shift, target: String((await one(q, `SELECT value FROM settings WHERE key='health_target'`))?.value ?? '07:30') },
    totals: { total: total.total, active: total.active, inactive: total.total - total.active },
    tiles: { available: by.available || 0, in_use: by.in_use || 0, in_transit: by.in_transit || 0, overdue: overdue.c,
             maintenance: (by.ng || 0) + (by.maintenance || 0) + (by.acceptance || 0), no_movement_48h: stale.c },
    loadedByArea: Object.fromEntries(areaLoaded.map((r) => [r.area_id, r.loaded])),
    availability: stock.filter((r) => r.minimum > 0),
    updatedAt: new Date().toISOString(),
  };
}
