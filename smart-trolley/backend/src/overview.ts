import { all, one, Q } from './db.ts';

/** Screen 01 — everything on the Overview page in ONE round trip (few indexed GROUP BYs). */
export async function overview(q: Q) {
  const st = await all(q, `SELECT status, count(*)::int c FROM assets WHERE active GROUP BY status`);
  const by = Object.fromEntries(st.map((r) => [r.status, r.c]));
  const total = await one(q, `SELECT count(*)::int total, count(*) FILTER (WHERE active)::int active FROM assets`);
  const overdue = await one(q, `SELECT count(*)::int c FROM movements WHERE status='in_transit' AND expected_at < now()`);
  const stale = await one(q, `SELECT count(*)::int c FROM assets WHERE active AND status IN ('in_use','available') AND last_move_at < now() - interval '48 hours'`);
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
    ...late.map((m) => ({ tag: 'OVERDUE', title: m.asset_id, text: `${m.from_area} → ${m.to_area} · +${m.mins} min`, button: 'Call' })),
    ...low.map((a) => ({ tag: 'LOW STOCK', title: a.name, text: `${a.available} available, minimum ${a.minimum}`, button: 'Send' })),
  ];
  return {
    movement: { ...mv, hourly }, actions,
    totals: { total: total.total, active: total.active, inactive: total.total - total.active },
    tiles: { available: by.available || 0, in_use: by.in_use || 0, in_transit: by.in_transit || 0, overdue: overdue.c,
             maintenance: (by.ng || 0) + (by.maintenance || 0), no_movement_48h: stale.c },
    loadedByArea: Object.fromEntries(areaLoaded.map((r) => [r.area_id, r.loaded])),
    availability: stock.filter((r) => r.minimum > 0),
    updatedAt: new Date().toISOString(),
  };
}
