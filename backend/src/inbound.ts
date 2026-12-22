import { locationBlocked } from './movements.ts';
import { all, one, Q } from './db.ts';
import { notify } from './bus.ts';
import { who } from './util.ts';

const day = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
type R = { level: 'PASS' | 'WARN' | 'FAIL'; text: string; judgement?: string; code?: string };

/** R2 logic: checks run in a fixed order; the first failed check decides the judgement and code. */
export async function receiptChecks(q: Q, b: any) {
  const m = await one(q, `SELECT m.*, a.type atype FROM movements m JOIN assets a ON a.id=m.asset_id WHERE m.id=$1`, [b.movement_id]);
  if (!m) return null;
  const set = Object.fromEntries((await all(q, `SELECT key,value FROM settings WHERE key IN ('qty_tolerance_pct','qty_reject_pct')`)).map((r) => [r.key, Number(r.value)]));
  const tol = set.qty_tolerance_pct ?? 2, rej = set.qty_reject_pct ?? 10;
  const res: R[] = [];
  const atArea = b.at_area || m.to_area;
  res.push(atArea === m.to_area ? { level: 'PASS', text: `Tag scanned · expected at ${m.to_area}` } : { level: 'FAIL', text: `Not expected here: destination is ${m.to_area}`, judgement: 'reject', code: 'RJ-R01' });
  res.push(b.condition_ok !== false ? { level: 'PASS', text: `${m.atype === 'bin' ? 'Bin' : 'Trolley'} condition OK` } : { level: 'FAIL', text: 'Asset is damaged or dirty', judgement: 'reject', code: m.atype === 'bin' ? 'RJ-B01' : 'RJ-T01' });
  const part = b.scanned_part || m.part_no;
  res.push(!m.part_no || part === m.part_no ? { level: 'PASS', text: `Part ${part || '—'} matches` } : { level: 'FAIL', text: `Part ${part} does not match ${m.part_no}`, judgement: 'reject', code: 'RJ-P01' });
  const batch = b.scanned_batch || m.batch;
  res.push(!m.batch || batch === m.batch ? { level: 'PASS', text: `Batch ${batch || '—'} matches` } : { level: 'FAIL', text: `Batch ${batch} differs from ${m.batch}`, judgement: 'hold', code: 'RJ-Q11' });
  const counted = b.counted_qty === '' || b.counted_qty == null ? m.qty : Number(b.counted_qty);
  const diff = m.qty ? Math.round(((counted - m.qty) / m.qty) * 1000) / 10 : 0, ad = Math.abs(diff), code = counted < m.qty ? 'RJ-Q01' : 'RJ-Q02';
  res.push(ad === 0 || ad <= tol ? { level: 'PASS', text: `Quantity ${counted} of ${m.qty}` }
    : ad <= rej ? { level: 'WARN', text: `Quantity counted ${counted} of ${m.qty} (${diff}%) · tolerance ±${tol}%`, judgement: 'deviation', code }
    : { level: 'FAIL', text: `Quantity ${counted} of ${m.qty} (${diff}%) is beyond the ${rej}% reject limit`, judgement: 'reject', code });
  res.push(b.visual_ok !== false ? { level: 'PASS', text: 'Visual quality of parts OK' } : { level: 'FAIL', text: 'Visual quality doubtful', judgement: 'hold', code: 'RJ-Q12' });
  const first = res.find((r) => r.level !== 'PASS');
  return { movement: m, results: res, counted, diffPct: diff, suggestion: first ? { judgement: first.judgement, code: first.code, reason: first.text } : { judgement: 'accept' } };
}

export function inboundRoutes(app: any, db: any) {
  app.get('/api/rejection-codes', async () => all(db, 'SELECT * FROM rejection_codes ORDER BY code'));
  app.get('/api/inbound/arriving', async (req: any) => {
    const area = req.query.area || null;
    const rows = await all(db, `SELECT m.id, m.asset_id, a.type, m.from_area, m.to_area, m.part_no, m.batch, m.qty, m.departed_by, m.departed_at, m.expected_at,
        round(extract(epoch FROM now()-m.expected_at)/60)::int late_min FROM movements m JOIN assets a ON a.id=m.asset_id
      WHERE m.status='in_transit' AND ($1::text IS NULL OR m.to_area=$1) ORDER BY m.expected_at LIMIT 40`, [area]);
    const j = await all(db, `SELECT judgement, count(*)::int c FROM movements WHERE received_at >= $1 AND ($2::text IS NULL OR to_area=$2) AND judgement IS NOT NULL GROUP BY judgement`, [day(), area]);
    const n = (k: string) => j.find((x) => x.judgement === k)?.c || 0;
    const total = j.reduce((s, x) => s + x.c, 0);
    return { rows, awaiting: rows.length, judged: { accept: n('accept'), deviation: n('deviation'), hold: n('hold'), reject: n('reject'), total } };
  });
  app.post('/api/inbound/check', async (req: any, reply: any) => {
    const r = await receiptChecks(db, req.body); if (!r) return reply.code(404).send({ error: 'Movement not found' });
    const { movement, ...rest } = r; return { ...rest, expected: { part_no: movement.part_no, batch: movement.batch, qty: movement.qty, from: movement.from_area, by: movement.departed_by, at: movement.departed_at } };
  });
  app.post('/api/inbound/confirm', async (req: any, reply: any) => {
    const b = req.body, r = await receiptChecks(db, b); if (!r) return reply.code(404).send({ error: 'Movement not found' });
    const m = r.movement, j = b.judgement || r.suggestion.judgement, code = b.code || r.suggestion.code || null, by = who(req);
    if (m.status !== 'in_transit') return reply.code(409).send({ error: 'Already received' });
    if (await locationBlocked(db, req.user, m.to_area)) return reply.code(403).send({ error: `You are not assigned to location ${m.to_area}` });
    if (j !== 'accept' && !code) return reply.code(422).send({ error: 'A deviation / rejection code is required' });
    const assetFault = j === 'reject' && /^RJ-[TB]/.test(code || '');
    const status = j === 'hold' ? 'hold' : j === 'reject' ? 'rejected' : 'received';
    await db.tx(async (t: Q) => {
      await t.query(`UPDATE movements SET status=$2, received_at=now(), received_by=$3, judgement=$4, code=$5, counted_qty=$6, remarks=$7, receipt_checks=$8 WHERE id=$1`,
        [m.id, status, by, j, code, r.counted, b.remarks || null, JSON.stringify(r.results)]);
      if (j === 'accept' || j === 'deviation') await t.query(`UPDATE assets SET status='in_use', area_id=$2, status_since=now(), last_move_at=now(), load_qty=$3, updated_at=now() WHERE id=$1`, [m.asset_id, m.to_area, r.counted]);
      else if (j === 'hold') await t.query(`UPDATE assets SET status='hold', area_id=$2, status_since=now(), last_move_at=now(), updated_at=now() WHERE id=$1`, [m.asset_id, m.to_area]);
      else if (assetFault) {  // R2 "REJECT ASSET": asset goes to repair, ticket opened (load must be moved to a spare trolley)
        await t.query(`UPDATE assets SET status='ng', area_id=$2, status_since=now(), last_move_at=now(), updated_at=now() WHERE id=$1`, [m.asset_id, m.to_area]);
        await t.query(`INSERT INTO tickets(asset_id,kind,stage,priority,severity,ng_code,issue,reporter_name) VALUES($1,'ng','reported','high','major',$2,$3,$4)`, [m.asset_id, code, 'Rejected at receipt: ' + (b.remarks || code), by]);
      } else {  // REJECT load: return-to-sender movement is created, asset stays with load
        await t.query(`INSERT INTO movements(asset_id,kind,from_area,to_area,part_no,batch,qty,status,departed_at,expected_at,departed_by) VALUES($1,'return',$2,$3,$4,$5,$6,'in_transit',now(),now()+interval '20 minutes',$7)`,
          [m.asset_id, m.to_area, m.from_area, m.part_no, m.batch, m.qty, by]);
        await t.query(`UPDATE assets SET status='in_transit', status_since=now(), last_move_at=now(), updated_at=now() WHERE id=$1`, [m.asset_id]);
      }
      await t.query(`INSERT INTO events(type,asset_id,by_user,payload) VALUES('receipt',$1,$2,$3)`, [m.asset_id, by, JSON.stringify({ judgement: j, code })]);
    });
    notify(['assets', 'movements']);
    return { ok: true, judgement: j, code, assetFault };
  });
  app.post('/api/assets/:id/unload', async (req: any, reply: any) => {
    const a = await one(db, `UPDATE assets SET status='available', load_qty=0, part_no=NULL, batch=NULL, status_since=now(), updated_at=now() WHERE id=$1 AND status='in_use' RETURNING id`, [req.params.id]);
    if (!a) return reply.code(409).send({ error: 'Asset is not loaded' }); notify(['assets']); return a;
  });
}
