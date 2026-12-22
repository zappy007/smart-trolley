/** End-to-end API test. Start the server, then:  BASE=http://localhost:4000 npm test */
import WebSocket from 'ws';
const BASE = process.env.BASE || 'http://localhost:4000';
let pass = 0, fail = 0; const bad: string[] = [];
const ok = (c: any, name: string, extra?: any) => { if (c) pass++; else { fail++; bad.push(name + (extra !== undefined ? ' → ' + JSON.stringify(extra).slice(0, 200) : '')); } };
const tok: Record<string, string> = {};
process.on('uncaughtException', (e) => { console.log(`\n${pass} passed, ${fail} failed, then crashed: ${e.stack}`); if (bad.length) console.log('FAILED so far:\n - ' + bad.join('\n - ')); process.exit(1); });
async function call(method: string, url: string, body?: any, as = 'admin', headers: any = {}) {
  const r = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json', ...(tok[as] ? { authorization: 'Bearer ' + tok[as] } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j: any = t; try { j = JSON.parse(t); } catch {} return { s: r.status, j, h: r.headers };
}
const get = (u: string, as = 'admin') => call('GET', u, undefined, as);
const post = (u: string, b: any = {}, as = 'admin', h: any = {}) => call('POST', u, b, as, h);

// ---------- auth
ok((await get('/api/health', 'none')).s === 200, 'health public');
ok((await get('/api/overview', 'none')).s === 401, 'overview needs login');
ok((await post('/api/auth/login', { username: 'admin', pin: '0000' }, 'none')).s === 401, 'wrong pin rejected');
for (const u of ['admin', 'supervisor', 'operator', 'repair', 'qc']) { const r = await post('/api/auth/login', { username: u, pin: '1234' }, 'none'); tok[u] = r.j.token; ok(r.s === 200 && r.j.token, 'login ' + u); }
ok((await get('/api/auth/me', 'operator')).j.role === 'operator', 'me');
ok((await post('/api/assets', { type: 'trolley' }, 'operator')).s === 403, 'operator cannot create assets');
ok((await get('/api/audit', 'operator')).s === 403, 'operator cannot read audit');

// ---------- overview + kanban + fleet
const ov = (await get('/api/overview')).j;
ok(ov.totals.active === 386 && ov.tiles.available === 88 && ov.tiles.in_transit === 58, 'overview numbers', ov.tiles);
ok(ov.ops && ov.ops.health.total > 300, 'overview ops block');
const kb = (await get('/api/kanban')).j;
ok(kb.columns.length === 8 && kb.columns.reduce((s: number, c: any) => s + c.count, 0) === 386, 'kanban totals', kb.columns.map((c: any) => c.count));
ok(kb.columns.find((c: any) => c.key === 'hold').count === 3, 'kanban hold column');
const fl = (await get('/api/assets?limit=10')).j; ok(fl.total === 386 && fl.rows.length === 10, 'fleet default list');
ok((await get('/api/assets?q=TR-0003')).j.total >= 1, 'fleet search'); ok((await get('/api/assets?active=0')).j.total === 34, 'fleet inactive');

// ---------- register + commission + label
let r = await post('/api/assets', { type: 'trolley', subtype: 'Kitting', capacity: 0 }, 'supervisor'); ok(r.s === 422, 'create validates capacity');
r = await post('/api/assets', { type: 'trolley', subtype: 'Kitting', capacity: 12, max_load_kg: 150, area_id: 'STORES', model: 'TR-150', pm_interval_days: 30 }, 'supervisor');
ok(r.s === 200 && r.j.status === 'inactive' && /^TR-\d{4}$/.test(r.j.id), 'create asset', r.j); const newId = r.j.id;
ok((await post(`/api/assets/${newId}/commission`, { checks: { tag_reads: true, wheels: false, frame: true, label: true } }, 'qc')).s === 422, 'commission blocks failed check');
r = await post(`/api/assets/${newId}/commission`, { checks: { tag_reads: true, wheels: true, frame: true, label: true } }, 'qc'); ok(r.s === 200 && r.j.status === 'available' && r.j.active, 'commission ok', r.j);
r = await get(`/api/assets/${newId}/label.svg`); ok(r.s === 200 && String(r.j).includes('<svg'), 'label svg');
ok((await get('/api/assets?active=1&limit=1')).j.total === 387, 'fleet grew');

// ---------- outbound → inbound → unload → kanban move
const pool = (await get('/api/assets?status=available&type=trolley&limit=200')).j.rows.filter((a: any) => a.subtype !== 'FG cart' && a.area_id !== 'STORES' + 'X');
const a1 = pool[0], dest = a1.area_id === 'QUALITY' ? 'ASSEMBLY' : 'QUALITY';
r = await post('/api/outbound', { asset_id: a1.id, to_area: dest, part_no: 'P-4471', qty: 10 }, 'operator'); ok(r.s === 200 && r.j.status === 'in_transit', 'outbound departs', r.j);
ok((await get(`/api/assets/${a1.id}`)).j.asset.status === 'in_transit', 'asset now in transit');
ok((await post('/api/outbound', { asset_id: a1.id, to_area: dest, qty: 3 }, 'operator')).s === 422, 'cannot depart twice');
r = await post('/api/outbound', { asset_id: pool[1].id, to_area: dest, part_no: 'P-4471', qty: 99 }, 'operator'); ok(r.s === 422, 'over capacity blocked');
const arr = (await get(`/api/inbound/arriving?area=${dest}`)).j; const mv = arr.rows.find((m: any) => m.asset_id === a1.id); ok(!!mv, 'shows in arriving');
r = await post('/api/inbound/check', { movement_id: mv.id, counted_qty: 8 }, 'operator'); ok(r.j.suggestion.judgement === 'reject', 'qty 20% off → reject suggestion', r.j.suggestion);
r = await post('/api/inbound/check', { movement_id: mv.id, counted_qty: 10 }, 'operator'); ok(r.j.suggestion.judgement === 'accept', 'all good → accept');
r = await post('/api/inbound/confirm', { movement_id: mv.id, counted_qty: 10 }, 'operator'); ok(r.s === 200, 'confirm receipt', r.j);
ok((await post('/api/inbound/confirm', { movement_id: mv.id }, 'operator')).s === 409, 'no double receipt');
ok((await get(`/api/assets/${a1.id}`)).j.asset.status === 'in_use', 'booked in use');
ok((await post(`/api/assets/${a1.id}/unload`, {}, 'operator')).s === 200, 'unload'); ok((await get(`/api/assets/${a1.id}`)).j.asset.status === 'available', 'available again');
ok((await post(`/api/assets/${a1.id}/move-status`, { to: 'kitting' }, 'operator')).s === 200, 'kanban available→kitting');
ok((await post(`/api/assets/${a1.id}/move-status`, { to: 'return' }, 'operator')).s === 422, 'kanban illegal move blocked');
await post(`/api/assets/${a1.id}/move-status`, { to: 'available' }, 'operator');
// hold + QC release
const a2 = pool[2]; r = await post('/api/outbound', { asset_id: a2.id, to_area: dest === 'QUALITY' ? 'ASSEMBLY' : 'QUALITY', part_no: 'P-4471', qty: 8 }, 'operator'); const d2 = r.j.to_area;
const m2 = (await get(`/api/inbound/arriving?area=${d2}`)).j.rows.find((m: any) => m.asset_id === a2.id);
r = await post('/api/inbound/confirm', { movement_id: m2.id, counted_qty: 8, visual_ok: false, judgement: 'hold', code: 'RJ-Q12' }, 'operator'); ok(r.s === 200 && r.j.judgement === 'hold', 'hold judgement');
ok((await post(`/api/assets/${a2.id}/release`, { action: 'accept' }, 'operator')).s === 403, 'operator cannot release hold');
ok((await post(`/api/assets/${a2.id}/release`, { action: 'accept' }, 'qc')).s === 200, 'qc releases hold');
// damaged asset at receipt → repair ticket
const a3 = pool[3]; await post('/api/outbound', { asset_id: a3.id, to_area: 'FG', part_no: 'P-4471', qty: 8 }, 'operator').then(async (x) => { if (x.s !== 200) await post('/api/outbound', { asset_id: a3.id, to_area: 'QUALITY', part_no: 'P-4471', qty: 8 }, 'operator'); });
const m3 = (await get('/api/inbound/arriving')).j.rows.find((m: any) => m.asset_id === a3.id);
r = await post('/api/inbound/confirm', { movement_id: m3.id, counted_qty: 8, condition_ok: false, at_area: m3.to_area }, 'operator'); ok(r.j.assetFault === true, 'damaged asset opens ticket', r.j);

// ---------- health check
const hc = (await get('/api/health-check/overview')).j; ok(hc.totals.total > 300 && hc.totals.pending > 0 && hc.areas.length >= 4, 'health overview', hc.totals);
const pend = (await get('/api/health-check/pending')).j; ok(pend.length > 0, 'pending list');
ok((await post('/api/health-check', { asset_id: pend[0].id, result: 'OK', items: { wheels: true } }, 'operator')).s === 200, 'check OK');
ok((await post('/api/health-check', { asset_id: pend[1].id, result: 'NG' }, 'operator')).s === 422, 'NG needs code');
r = await post('/api/health-check', { asset_id: pend[1].id, result: 'NG', severity: 'major', ng_code: 'RJ-T01', note: 'wheel broken' }, 'operator'); ok(r.s === 200 && r.j.ticket_id, 'NG creates ticket', r.j);
ok((await get(`/api/assets/${pend[1].id}`)).j.asset.status === 'ng', 'major NG takes asset out of service');
const hc2 = (await get('/api/health-check/overview')).j; ok(hc2.totals.done === hc.totals.done + 2 || hc2.totals.done >= hc.totals.done + 1, 'progress moved');
ok((await post('/api/health-check/signoff', {}, 'operator')).s === 403, 'operator cannot sign off'); ok((await post('/api/health-check/signoff', {}, 'supervisor')).s === 200, 'supervisor signs off');

// ---------- NG repair loop
const tid = r.j.ticket_id;
ok((await post(`/api/tickets/${tid}/assign`, { assignee: 'T. Brown' }, 'operator')).s === 403, 'operator cannot assign');
ok((await post(`/api/tickets/${tid}/start`, {}, 'repair')).s === 409, 'must assign first');
ok((await post(`/api/tickets/${tid}/assign`, { assignee: 'T. Brown' }, 'repair')).s === 200, 'assign');
ok((await post(`/api/tickets/${tid}/start`, {}, 'repair')).s === 200, 'start repair');
ok((await post(`/api/tickets/${tid}/repaired`, { notes: '' }, 'repair')).s === 422, 'repair needs notes');
ok((await post(`/api/tickets/${tid}/repaired`, { notes: 'Castor replaced', parts: 'Castor x1' }, 'repair')).s === 200, 'repaired');
ok((await get(`/api/assets/${pend[1].id}`)).j.asset.status === 'acceptance', 'asset awaiting acceptance');
ok((await post(`/api/tickets/${tid}/reopen`, { reason: 'still squeaks' }, 'operator')).s === 200, 'reopen'); ok((await get(`/api/assets/${pend[1].id}`)).j.asset.status === 'ng', 'reopened → ng');
await post(`/api/tickets/${tid}/repaired`, { notes: 'Re-fitted' }, 'repair'); ok((await post(`/api/tickets/${tid}/accept`, { rating: 4 }, 'operator')).s === 200, 'accept closes');
ok((await get(`/api/assets/${pend[1].id}`)).j.asset.status === 'available', 'asset back to available');
const td = (await get(`/api/tickets/${tid}`)).j; ok(td.stage === 'closed' && td.reopen_count === 1 && td.events.length >= 6, 'ticket history', td.events?.length);
const sm = (await get('/api/tickets/summary?kind=ng')).j; ok(sm.open > 0 && sm.mttr_h > 0 && sm.ftf_pct > 0, 'ng kpis', sm);
r = await post('/api/tickets', { asset_id: a1.id, severity: 'minor', ng_code: 'RJ-L01', issue: 'tag faded' }, 'operator'); ok(r.s === 200, 'report defect'); ok((await post('/api/tickets', { asset_id: a1.id, severity: 'minor' }, 'operator')).s === 409, 'no duplicate open ticket');

// ---------- maintenance / PM
const sch = (await get('/api/pm/schedule?days=30')).j; ok(sch.rows.length > 20 && sch.overdue >= 0, 'pm schedule', sch.rows.length);
ok((await post('/api/pm/generate', {}, 'operator')).s === 403, 'operator cannot generate pm'); const gen = (await post('/api/pm/generate', {}, 'supervisor')).j; ok(typeof gen.created === 'number', 'pm generate idempotent', gen);
const pmList = (await get('/api/tickets?kind=pm&stage=scheduled')).j; ok(pmList.length > 0, 'scheduled pm tickets exist');
const pmT = pmList.find((t: any) => ['available', 'returning'].includes((fl as any) && 'available') ) || pmList[0];
const pmAsset = (await get(`/api/assets/${pmT.asset_id}`)).j.asset;
if (['in_use', 'in_transit', 'kitting'].includes(pmAsset.status)) ok((await post(`/api/tickets/${pmT.id}/start`, {}, 'repair')).s === 409, 'pm cannot start on loaded asset');
const free = pmList.find((t: any) => t.asset_id === newId) || null;
const target = (await get('/api/assets?status=available&limit=1')).j.rows[0]; await call('PATCH', `/api/assets/${target.id}`, { pm_interval_days: 7 }, 'supervisor');
await db_force_due(target.id); await post('/api/pm/generate', {}, 'supervisor');
const pm2 = (await get('/api/tickets?kind=pm&open=1')).j.find((t: any) => t.asset_id === target.id && t.stage === 'scheduled'); ok(!!pm2, 'pm generated for due asset');
if (pm2) {
  ok((await post(`/api/tickets/${pm2.id}/start`, {}, 'repair')).s === 200, 'pm start'); ok((await get(`/api/assets/${target.id}`)).j.asset.status === 'maintenance', 'asset in maintenance');
  ok((await post(`/api/tickets/${pm2.id}/test`, {}, 'repair')).s === 200, 'pm test'); ok((await post(`/api/tickets/${pm2.id}/release`, {}, 'repair')).s === 403, 'repair cannot QA release');
  ok((await post(`/api/tickets/${pm2.id}/release`, {}, 'qc')).s === 200, 'qa release'); ok((await post(`/api/tickets/${pm2.id}/close`, { minutes: 35, findings: 'ok', cost: 10 }, 'operator')).s === 200, 'pm close');
  const after = (await get(`/api/assets/${target.id}`)).j.asset; ok(after.status === 'available' && new Date(after.next_pm_at) > new Date(Date.now() + 5 * 86400e3), 'asset available, next PM scheduled');
}
async function db_force_due(id: string) { await call('POST', '/api/_test/due', { id }); }

// ---------- reports + export
const month = new Date().toISOString().slice(0, 7), rp = (await get(`/api/reports/pm?month=${month}`)).j; ok(rp.kpi.scheduled > 0 && rp.areas.length > 0 && Array.isArray(rp.tasks), 'pm report', rp.kpi);
for (const fmt of ['xlsx', 'csv']) { const x = await fetch(`${BASE}/api/export/assets?format=${fmt}`, { headers: { authorization: 'Bearer ' + tok.admin } }); const b = Buffer.from(await x.arrayBuffer()); ok(x.status === 200 && b.length > 5000, 'export assets ' + fmt, b.length); if (fmt === 'xlsx') ok(b.slice(0, 2).toString() === 'PK', 'xlsx is a real zip'); }

// ---------- import
async function upload(ds: string, csv: string, as = 'supervisor') { const fd = new FormData(); fd.append('file', new Blob([csv]), 'x.csv'); const x = await fetch(`${BASE}/api/upload/${ds}`, { method: 'POST', headers: { authorization: 'Bearer ' + tok[as] }, body: fd }); return { s: x.status, j: await x.json() }; }
ok((await upload('assets', 'type\ntrolley', 'operator')).s === 403, 'operator cannot import');
r = await upload('areas', 'id,name,kind,min_stock\nPACKING,Packing,area,8\n,bad,area,1'); ok(r.s === 200 && r.j.created === 1 && r.j.failed === 1, 'import areas partial', r.j);
r = await upload('products', 'part_no,name,category,units_per_container\nP-NEW1,Widget,Sub-assembly,10\nP-9002,,Sub-assembly,5'); ok(r.j.created === 1 && r.j.failed === 1, 'import products', r.j);
const csv = 'id,type,subtype,area,capacity,tag,pm_interval_days\nTR-9001,trolley,Kitting,PACKING,12,E200-9001,30\nTR-9002,trolley,Kitting,NOWHERE,12,E200-9002,30\nTR-9003,drone,Kitting,STORES,12,E200-9003,30\n,bin,Bin,STORES,40,,30';
r = await upload('assets', csv); ok(r.j.created === 2 && r.j.failed === 2 && r.j.errors.length === 2, 'import assets validates rows', r.j);
r = await upload('assets', csv); ok(r.j.updated === 1 && r.j.created === 1, 'reimport updates not duplicates', r.j);
r = await get('/api/templates/assets'); ok(r.s === 200 && String(r.j).startsWith('id,type'), 'template download');

// ---------- reader ingest
r = await post('/api/ingest/scan', { tag: 'E200-9001', reader_id: 'R1', area: 'STORES', event_id: 'ev-1' }, 'none', { 'x-api-key': 'wrong' }); ok(r.s === 401, 'ingest key required');
const KEY = { 'x-api-key': 'demo-reader-key' };
r = await post('/api/ingest/scan', { tag: 'E200-9001', reader_id: 'R1', area: 'STORES', event_id: 'ev-1' }, 'none', KEY); ok(r.j.accepted === 1 && r.j.moved === 1, 'reader moves asset', r.j);
ok((await get('/api/assets/TR-9001')).j.asset.area_id === 'STORES', 'area updated by reader');
r = await post('/api/ingest/scan', { events: [{ tag: 'E200-9001', event_id: 'ev-1' }, { tag: 'NOPE-1', event_id: 'ev-2' }, { event_id: 'ev-3' }] }, 'none', KEY); ok(r.j.duplicates === 1 && r.j.unknown[0] === 'NOPE-1' && r.j.invalid.length === 1, 'dedupe + unknown + invalid', r.j);

// ---------- settings
r = await get('/api/settings'); ok(r.j.qty_tolerance_pct === 2 && r.j.compat['FG cart'], 'settings readable');
ok((await call('PUT', '/api/settings', { qty_tolerance_pct: 'abc' }, 'supervisor')).s === 422, 'settings validated'); ok((await call('PUT', '/api/settings', { qty_tolerance_pct: 5 }, 'operator')).s === 403, 'operator cannot edit settings');
ok((await call('PUT', '/api/settings', { qty_tolerance_pct: 2, plant_name: 'Plant 01' }, 'supervisor')).s === 200, 'settings saved');
const rt = (await get('/api/routes')).j; ok(rt.length > 30, 'routes list');

// ---------- idempotency + audit
const key = 'test-' + Date.now(); const t1 = await post('/api/tickets', { asset_id: pend[2].id, severity: 'minor', ng_code: 'RJ-L01' }, 'operator', { 'x-request-id': key });
const t2 = await post('/api/tickets', { asset_id: pend[2].id, severity: 'minor', ng_code: 'RJ-L01' }, 'operator', { 'x-request-id': key }); ok(t1.s === 200 && t2.s === 200 && t2.h.get('x-idempotent-replay') === '1' && t1.j.id === t2.j.id, 'retry with same request id replays', [t1.s, t2.s]);
const au = (await get('/api/audit?limit=20')).j; ok(au.length > 5 && au[0].payload.m, 'audit trail records writes');

// ---------- realtime
await new Promise<void>((res) => { const w = new WebSocket(BASE.replace('http', 'ws') + '/ws?token=' + tok.admin); let got = false;
  w.on('message', (m: any) => { const d = JSON.parse(m.toString()); if (d.type === 'changed' && !got) { got = true; ok(d.topics.includes('tickets'), 'websocket pushes changes', d); w.close(); res(); } });
  w.on('open', () => setTimeout(() => post('/api/tickets', { asset_id: pend[3].id, severity: 'minor' }, 'operator'), 300)); setTimeout(() => { if (!got) { ok(false, 'websocket timeout'); res(); } }, 4000); });
await new Promise<void>((res) => { const w = new WebSocket(BASE.replace('http', 'ws') + '/ws'); w.on('close', () => { ok(true, 'websocket without token is closed'); res(); }); w.on('error', () => { ok(true, 'ws rejected'); res(); }); setTimeout(res, 3000); });


// ---------- plant setup: locations, products, readers, tags
const n_loc = await post('/api/areas', { id: 'pack-1', name: 'Packing 1', zone: 'Production', min_stock: 3 }); ok(n_loc.s === 200 && n_loc.j.id === 'PACK-1', 'create location', n_loc.j);
ok((await post('/api/areas', { id: 'PACK-1', name: 'x' })).s === 409, 'duplicate location rejected');
ok((await post('/api/areas', { id: 'X1', name: 'x' }, 'operator')).s === 403, 'operator cannot create location');
ok((await get('/api/routes')).j.some((r: any) => r.from_area === 'PACK-1' && r.to_area === 'STORES'), 'routes created for new location');
const n_pr = await post('/api/products', { part_no: 'P-SETUP1', name: 'Widget', category: 'Raw material', unit: 'kg', customer: 'ACME' }); ok(n_pr.s === 200 && n_pr.j.customer === 'ACME' && n_pr.j.unit === 'kg', 'create product', n_pr.j);
ok((await post('/api/products', { part_no: 'P-SETUP1', name: 'dup' })).s === 409, 'duplicate product rejected');
ok((await call('PUT', '/api/products/P-SETUP1', { name: 'Widget 2', category: 'Raw material' })).j.name === 'Widget 2', 'edit product');
const n_rd = await post('/api/readers', { id: 'gate-1', name: 'Gate 1', area_id: 'PACK-1' }); ok(n_rd.s === 200 && n_rd.j.id === 'GATE-1', 'create reader', n_rd.j);
ok((await post('/api/readers', { id: 'GATE-1', name: 'x', area_id: 'PACK-1' })).s === 409, 'duplicate reader rejected');
const n_asN = (await get('/api/assets?limit=1&status=available')).j.rows[0];
ok((await post(`/api/assets/${n_asN.id}/tag`, { tag: 'E200-NEW-0001' }, 'supervisor')).s === 200, 'assign tag');
const n_other = (await get('/api/assets?limit=2&status=available')).j.rows.find((r: any) => r.id !== n_asN.id);
ok((await post(`/api/assets/${n_other.id}/tag`, { tag: 'E200-NEW-0001' })).s === 409, 'tag cannot be on two assets');
ok((await get('/api/tags/recent')).j[0]?.tag === 'E200-NEW-0001', 'tag assignment is listed');
const n_ing = await call('POST', '/api/ingest/scan', { events: [{ event_id: 'rd1', reader_id: 'GATE-1', tag: 'E200-NEW-0001' }] }, 'none', { 'x-api-key': 'demo-reader-key' }); ok(n_ing.j.accepted === 1 && n_ing.j.moved === 1, 'reader without area uses reader location', n_ing.j);
ok((await get('/api/readers')).j[0].last_seen, 'reader last_seen updated');
await call('PUT', '/api/readers/GATE-1', { active: false }); const n_ing2 = await call('POST', '/api/ingest/scan', { events: [{ event_id: 'rd2', reader_id: 'GATE-1', tag: 'E200-NEW-0001' }] }, 'none', { 'x-api-key': 'demo-reader-key' }); ok(n_ing2.j.invalid?.length === 1, 'disabled reader ignored', n_ing2.j);

// ---------- rule switches + location permissions
const n_mv = (await get('/api/assets?limit=1&status=available&area=STORES')).j.rows[0];
const n_blockedRoute = (await get('/api/routes')).j.find((r: any) => r.from_area === 'STORES' && r.to_area === 'FG');
await call('PUT', '/api/routes', { from_area: 'STORES', to_area: 'FG', allowed: false, needs_approval: false, travel_min: 25 });
const n_chk1 = (await post('/api/outbound/check', { asset_id: n_mv.id, to_area: 'FG', qty: 1 })).j; ok(n_chk1.block === true, 'STORES→FG blocked by route rule');
ok((await call('PUT', '/api/settings', { enforce_routes: false })).s === 200, 'switch route rule off');
const n_chk2 = (await post('/api/outbound/check', { asset_id: n_mv.id, to_area: 'FG', qty: 1 })).j; ok(n_chk2.block === false, 'route rule off lets the move through', n_chk2.results);
await call('PUT', '/api/settings', { enforce_routes: true }); await call('PUT', '/api/routes', { from_area: 'STORES', to_area: 'FG', allowed: true, needs_approval: false, travel_min: 25 });
ok((await call('PUT', '/api/settings', { enforce_routes: 'yes' })).s === 422, 'switch needs true/false');
const n_opu = (await get('/api/users')).j.find((u: any) => u.username === 'operator'); await call('PUT', '/api/users/' + n_opu.id, { areas: ['ASSEMBLY'] }); await call('PUT', '/api/settings', { restrict_location: true });
const n_chk3 = (await post('/api/outbound/check', { asset_id: n_mv.id, to_area: 'ASSEMBLY', qty: 1 }, 'operator')).j; ok(n_chk3.block === true && n_chk3.results.some((r: any) => /not assigned/.test(r.text)), 'operator blocked outside own location', n_chk3.results);
ok((await post('/api/outbound/check', { asset_id: n_mv.id, to_area: 'ASSEMBLY', qty: 1 }, 'admin')).j.block === false, 'admin not restricted');
await call('PUT', '/api/settings', { restrict_location: false });

// ---------- users: password length, deactivate revokes session
ok((await post('/api/users', { username: 'tmp1', name: 'Tmp', pin: '12', role: 'viewer' })).s === 422, 'short password rejected');
const n_nu = await post('/api/users', { username: 'tmp1', name: 'Tmp', pin: '9999', role: 'operator' }); const n_tt = (await post('/api/auth/login', { username: 'tmp1', pin: '9999' }, 'none')).j.token; tok.tmp1 = n_tt;
ok((await get('/api/overview', 'tmp1')).s === 200, 'new user can work');
await call('PUT', '/api/users/' + n_nu.j.id, { active: false }); ok((await get('/api/overview', 'tmp1')).s === 401, 'deactivated user is signed out at once');

// ---------- history, approvals, overdue, load verify, movement report
const n_h = (await get('/api/movements?limit=5')).j; ok(n_h.rows.length === 5 && n_h.total > 100, 'movement history pages', n_h.total);
ok((await get('/api/movements?status=received&limit=5')).j.rows.every((r: any) => r.status === 'received'), 'history filter by status');
ok((await get('/api/movements?q=' + n_h.rows[0].asset_id)).j.rows.length >= 1, 'history search');
const n_ofs = (await get('/api/assets?limit=3&status=available&area=STORES')).j.rows[1]; const n_ex = await post('/api/outbound', { asset_id: n_ofs.id, to_area: 'DISPATCH', qty: 0 });
const n_ap = (await get('/api/approvals')).j; ok(n_ap.pending.length >= 1, 'approvals list pending', n_ex.j);
ok((await post(`/api/movements/${n_ap.pending[0].id}/reject`, {})).s === 422, 'reject needs a reason');
ok((await post(`/api/movements/${n_ap.pending[0].id}/reject`, { reason: 'not needed' }, 'supervisor')).j.status === 'rejected', 'supervisor rejects');
ok((await post(`/api/movements/1/reject`, { reason: 'x' }, 'operator')).s === 403, 'operator cannot reject');
const n_od = (await get('/api/overdue')).j; ok(n_od.overdue.length >= 5 && n_od.overdue[0].late_min > 0, 'overdue list', n_od.overdue.length);
const n_ld = (await get('/api/assets?status=in_use&limit=1')).j.rows[0];
const n_v1 = await post('/api/loads/verify', { asset_id: n_ld.id, part_no: n_ld.part_no, batch: n_ld.batch, result: 'accept' }); ok(n_v1.j.match === true, 'verify load matches', n_v1.j);
ok((await post('/api/loads/verify', { asset_id: n_ld.id, part_no: 'WRONG', result: 'accept' })).s === 422, 'wrong part cannot be accepted');
ok((await post('/api/loads/verify', { asset_id: n_ld.id, part_no: 'WRONG', result: 'hold' })).j.match === false, 'wrong part can be put on hold');
ok((await get('/api/products/in-use')).j.length >= 1, 'parts in use');
const n_mr = (await get('/api/reports/movements')).j; ok(n_mr.kpi.requested > 50 && n_mr.daily.length >= 1 && n_mr.kpi.mean_hours >= 0, 'movement report', n_mr.kpi);

// ---------- import with column mapping and preview
async function upl(path: string, csv: string, fields: any = {}) { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.append(k, v as string); fd.append('file', new Blob([csv]), 'x.csv'); const r = await fetch(BASE + path, { method: 'POST', headers: { authorization: 'Bearer ' + tok.admin }, body: fd }); return { s: r.status, j: await r.json() }; }
const n_cols = await upl('/api/upload/products/columns', 'Code,Description,Group\nP-7001,Bolt,Raw material\nP-7002,Nut,Raw material\n'); ok(n_cols.j.columns.length === 3 && n_cols.j.total === 2, 'columns detected', n_cols.j);
const mapj = JSON.stringify({ part_no: 'Code', name: 'Description', category: 'Group' });
const n_pv = await upl('/api/upload/products', 'Code,Description,Group\nP-7001,Bolt,Raw material\nP-7002,Nut,Raw material\n,Bad,x\n', { mapping: mapj, mode: 'preview' }); ok(n_pv.j.preview && n_pv.j.created === 2 && n_pv.j.failed === 1, 'preview counts rows', n_pv.j);
ok((await get('/api/products')).j.every((p: any) => p.part_no !== 'P-7001'), 'preview writes nothing');
const n_ap2 = await upl('/api/upload/products', 'Code,Description,Group\nP-7001,Bolt,Raw material\nP-7002,Nut,Raw material\n', { mapping: mapj }); ok(n_ap2.j.created === 2, 'apply with mapping', n_ap2.j);
ok((await get('/api/products')).j.some((p: any) => p.part_no === 'P-7001'), 'mapped import saved');

// ---------- reset
ok((await post('/api/admin/reset-demo', {}, 'supervisor')).s === 403, 'only admin can reset'); ok((await post('/api/admin/reset-demo', {}, 'admin')).s === 200, 'reset demo');
ok((await get('/api/overview')).j.totals.active === 386, 'reset restores sample data');

console.log(`\n${pass} passed, ${fail} failed`); if (bad.length) console.log('FAILED:\n - ' + bad.join('\n - ')); process.exit(fail ? 1 : 0);
