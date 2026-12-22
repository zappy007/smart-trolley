import { useState } from 'react';
import { useLive } from './live';
import { download, fmt } from './api';
import { Bar, Header, Stat } from './ui';

const months = () => Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return d.toISOString().slice(0, 7); });
const EXPORTS: [string, string][] = [['assets', 'All trolleys and bins'], ['movements', 'Movements · last 90 days'], ['tickets', 'Repair and PM tickets · last 180 days'], ['health', 'Daily health checks · last 90 days']];
function MovementReport() {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const [f, setF] = useState({ from: iso(new Date(Date.now() - 29 * 864e5)), to: iso(new Date()), type: '' });
  const { data: r } = useLive<any>(`/api/reports/movements?from=${f.from}T00:00:00&to=${f.to}T23:59:59${f.type ? '&type=' + f.type : ''}`, ['movements']); const k = r?.kpi;
  const max = Math.max(1, ...(r?.daily || []).map((d: any) => d.requested));
  return (<>
    <Header eyebrow="09 — Analyse" title="Movement report" sub="Departures, receipts and rejections for any period. Daily groups use UTC." actions={<button className="pri" onClick={() => window.print()}>Print / save as PDF</button>} />
    <div className="filters"><label className="inl">From <input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label><label className="inl">To <input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
      <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">All movements</option><option value="internal">Internal</option><option value="external">Outside plant</option><option value="return">Return</option></select></div>
    {k && <><div className="tiles four"><Stat label="Requested" value={k.requested} /><Stat label="Received" value={k.received} c="var(--c1)" /><Stat label="Rejected" value={k.rejected} warn={k.rejected > 0} sub={`${k.hold} on hold`} /><Stat label="Mean request to receipt" value={k.requested ? `${k.mean_hours} h` : '—'} sub="includes time waiting for approval" /></div>
    <div className="two"><section><h3>Per day</h3>{r.daily.map((d: any) => <div key={d.day} className="hl dayrow"><span>{d.day}</span><div className="pbar"><i style={{ width: (d.requested / max) * 100 + '%', background: 'var(--accent)' }} /></div><b>{d.requested}</b></div>)}{!r.daily.length && <p className="muted">No records yet.</p>}</section>
    <section><h3>Busiest routes</h3><table><thead><tr><th>Route</th><th>Moves</th><th>Rejected</th></tr></thead><tbody>{r.routes.map((x: any) => <tr key={x.from_area + x.to_area}><td>{x.from_area} → {x.to_area}</td><td>{x.n}</td><td className={x.rejected ? 'red' : ''}>{x.rejected}</td></tr>)}</tbody></table>
      {r.codes.length > 0 && <><h4>Rejection and deviation codes</h4><table><tbody>{r.codes.map((c: any) => <tr key={c.code}><td>{c.code}</td><td>{c.n}</td></tr>)}</tbody></table></>}</section></div></>}
  </>);
}
export default function Reports() {
  const [tab, setTab] = useState('pm');
  return (<><div className="tabs"><a className={tab === 'pm' ? 'on' : ''} onClick={() => setTab('pm')}>PM report</a><a className={tab === 'mv' ? 'on' : ''} onClick={() => setTab('mv')}>Movement report</a></div>{tab === 'pm' ? <PmReport /> : <MovementReport />}</>);
}
function PmReport() {
  const [m, setM] = useState(months()[0]);
  const { data: r } = useLive<any>('/api/reports/pm?month=' + m, ['tickets']);
  const k = r?.kpi;
  return (<>
    <Header eyebrow="09 — Analyse" title="PM report" sub="Preventive maintenance for the month: what was planned, what was done, and what is late."
      actions={<><select value={m} onChange={(e) => setM(e.target.value)} style={{ width: 140 }}>{months().map((x) => <option key={x}>{x}</option>)}</select>
        <button onClick={() => download(`/api/export/pm?month=${m}&format=xlsx`, `pm-report-${m}.xlsx`)}>Excel</button><button onClick={() => download(`/api/export/pm?month=${m}&format=csv`, `pm-report-${m}.csv`)}>CSV</button><button className="pri" onClick={() => window.print()}>Print / save as PDF</button></>} />
    {k && <><div className="tiles">
      <Stat label="Scheduled" value={k.scheduled} /><Stat label="Completed" value={k.completed} c="var(--c1)" sub={`${k.completion_pct}% of plan`} /><Stat label="On time" value={`${k.on_time_pct}%`} sub="of completed tasks" />
      <Stat label="Overdue" value={k.overdue} warn={k.overdue > 0} /><Stat label="Avg time / task" value={`${k.avg_minutes} min`} /><Stat label="Parts cost" value={k.parts_cost.toFixed(0)} /><Stat label="Tasks listed" value={r.tasks.length} /></div>
    <div className="two"><section><h3>By area</h3><table><thead><tr><th>Area</th><th>Planned</th><th>Done</th><th>Completion</th><th>Overdue</th></tr></thead><tbody>
      {r.areas.map((a: any) => <tr key={a.area}><td>{a.area}</td><td>{a.scheduled}</td><td>{a.completed}</td><td style={{ width: '40%' }}><div className="hl"><Bar pct={a.completion_pct} color={a.completion_pct >= 90 ? 'var(--c1)' : 'var(--c2)'} /><span>{a.completion_pct}%</span></div></td><td className={a.overdue ? 'red' : ''}>{a.overdue}</td></tr>)}</tbody></table>
      <h4>Data exports</h4>{EXPORTS.map(([k2, l]) => <div key={k2} className="exp"><span>{l}</span><span><button className="mini" onClick={() => download(`/api/export/${k2}?format=xlsx`, `${k2}.xlsx`)}>Excel</button><button className="mini" onClick={() => download(`/api/export/${k2}?format=csv`, `${k2}.csv`)}>CSV</button></span></div>)}</section>
    <section><h3>Tasks · {m}</h3><table><thead><tr><th>Ticket</th><th>Asset</th><th>Area</th><th>Type</th><th>Due</th><th>Status</th><th>Min</th></tr></thead><tbody>
      {r.tasks.slice(0, 60).map((t: any) => <tr key={t.id}><td>{t.code}</td><td>{t.asset_id}</td><td>{t.area_id}</td><td>{t.pm_type}</td><td>{fmt.d(t.due_date)}</td><td>{t.stage === 'closed' ? 'Done' : new Date(t.due_date) < new Date() ? <span className="red">Overdue</span> : fmt.st(t.stage)}</td><td>{t.pm_minutes || ''}</td></tr>)}</tbody></table>
      {r.tasks.length > 60 && <p className="muted">Showing 60 of {r.tasks.length}. Export for the full list.</p>}</section></div></>}
  </>);
}
