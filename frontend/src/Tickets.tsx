import { useEffect, useState } from 'react';
import { useLive } from './live';
import { fmt, go, jget, jpost } from './api';
import { Header, Modal, Pill, Stat, useToast } from './ui';
import Defect from './Defect';

const NG_FLOW = [['reported', 'Reported'], ['assigned', 'Assigned'], ['in_repair', 'In repair'], ['awaiting_acceptance', 'Awaiting acceptance'], ['closed', 'Closed · 7 days']];
const PM_FLOW = [['scheduled', 'Scheduled'], ['in_repair', 'In progress'], ['test', 'Function test'], ['qa_release', 'QA release'], ['closed', 'Done · 7 days']];
const SEV: Record<string, string> = { critical: 'overdue', high: 'awaiting_approval', medium: '', low: 'available' };

export default function Tickets({ mode, role }: { mode: 'ng' | 'pm'; role: string }) {
  const pm = mode === 'pm', flow = pm ? PM_FLOW : NG_FLOW;
  const [picked, setPicked] = useState(''), [stage, setStage] = useState(''), [sel, setSel] = useState<number | null>(null), [defect, setDefect] = useState(false), [form, setForm] = useState<any>({}), [staff, setStaff] = useState<any[]>([]);
  const { data: sum } = useLive<any>(`/api/tickets/summary?kind=${mode}`, ['tickets']);
  const { data: list } = useLive<any[]>(`/api/tickets?kind=${mode}${stage ? '&stage=' + stage : '&open=1'}`, ['tickets', 'assets']);
  const { data: sch } = useLive<any>('/api/pm/schedule?days=30', ['tickets', 'assets']);
  const { data: t, live } = useLive<any>(sel ? `/api/tickets/${sel}` : '/api/health', ['tickets']);
  const { toast, say } = useToast(); useEffect(() => { jget('/api/staff').then((s) => Array.isArray(s) && setStaff(s)); }, []); useEffect(() => { setForm({}); }, [sel]);
  const can = (...r: string[]) => r.includes(role);
  const act = async (a: string, body: any = {}) => { const r = await jpost(`/api/tickets/${sel}/${a}`, body); say(r.ok ? 'Saved' : r.data.error, !r.ok); if (r.ok) setForm({}); };
  const detail = sel && t?.id === sel ? t : null, s = detail?.stage;
  const btn = (label: string, a: string, body?: any, roles: string[] = ['admin', 'supervisor', 'repair'], dis = false) => can(...roles) ? <button className="pri" disabled={dis} onClick={() => act(a, body)}>{label}</button> : <small className="muted">Waiting for: {roles.filter((r) => r !== 'admin').join(' / ')}</small>;
  const slaTxt = (x: any) => x.stage === 'closed' ? '' : x.breached ? 'PAST SLA' : x.sla_due_at ? 'due ' + fmt.dt(x.sla_due_at) : '';
  return (<>
    <Header eyebrow={pm ? '08 — Operate' : '07 — Operate'} title={pm ? 'Maintenance' : 'NG feedback · repair loop'} sub={pm ? 'Preventive maintenance is generated automatically 7 days before it is due. Empty the asset, service it, test it, release it.' : 'From defect report to repair to user acceptance. Every step is timed against its SLA.'}
      actions={!pm && <button className="pri" onClick={() => setDefect(true)}>Report defect</button>} />
    <div className="flow">{flow.map(([k, l], i) => (<div key={k} className={'fstep' + (stage === k ? ' on' : '')} onClick={() => setStage(stage === k ? '' : k)}><b>{sum?.byStage?.[k] ?? 0}</b><span>{l}</span>{i < flow.length - 1 && <u>›</u>}</div>))}</div>
    <div className="tiles four">
      {pm ? <><Stat label="Due within 7 days" value={sch?.due_week ?? 0} /><Stat label="Overdue" value={sch?.overdue ?? 0} warn={!!sch?.overdue} /><Stat label="Open PM tasks" value={sum?.open ?? 0} /><Stat label="Past SLA" value={sum?.breached ?? 0} c={sum?.breached ? 'var(--danger)' : undefined} /></>
        : <><Stat label="Open tickets" value={sum?.open ?? 0} sub={`${sum?.reported_today ?? 0} reported today`} /><Stat label="Past SLA" value={sum?.breached ?? 0} warn={!!sum?.breached} /><Stat label="Avg repair time (30 d)" value={`${sum?.mttr_h ?? 0} h`} /><Stat label="Fixed first time" value={`${sum?.ftf_pct ?? 0}%`} sub={`rating ${sum?.rating ?? 0} / 5 · ${sum?.waiting_parts ?? 0} waiting parts`} /></>}
    </div>
    <div className="two wide">
      <section><h3>{stage ? fmt.st(stage) : 'Open'} tickets <span className="pill">{list?.length ?? 0}</span></h3>
        <table><thead><tr><th>Ticket</th><th>Asset</th><th>{pm ? 'Type' : 'Issue'}</th><th>Priority</th><th>Owner</th><th>SLA</th></tr></thead><tbody>
          {list?.map((x) => (<tr key={x.id} className={'click' + (sel === x.id ? ' sel' : '')} onClick={() => setSel(x.id)}><td>{x.code}</td><td>{x.asset_id}</td><td>{pm ? x.pm_type : (x.issue || '').slice(0, 34)}</td><td><Pill s={SEV[x.priority]}>{x.priority}</Pill></td><td>{x.assignee || '—'}</td><td className={x.breached ? 'red' : 'muted'}>{slaTxt(x)}</td></tr>))}
        </tbody></table>{list && !list.length && <p className="muted">Nothing here.</p>}
        {pm && sch && <><h4>PM schedule · next 30 days ({sch.rows.length})</h4><table><tbody>{sch.rows.slice(0, 12).map((r: any) => (<tr key={r.id} className="click" onClick={() => r.ticket_id ? setSel(r.ticket_id) : go('scan/' + r.id)}><td>{r.id}</td><td>{r.subtype}</td><td>{r.area_id}</td><td>{fmt.d(r.next_pm_at)}</td><td><Pill s={r.state === 'overdue' ? 'overdue' : r.state === 'due_week' ? 'awaiting_approval' : ''}>{fmt.st(r.state)}</Pill></td></tr>))}</tbody></table></>}
      </section>
      <section>{!detail ? <p className="muted">Select a ticket to see its history and next step.</p> : (<>
        <h3>{detail.code} · {detail.asset_id} <Pill s={SEV[detail.priority]}>{detail.priority}</Pill> <Pill>{fmt.st(detail.stage)}</Pill></h3>
        <p>{detail.issue}{detail.ng_code ? ` · ${detail.ng_code}` : ''}</p>
        <p className="muted">{detail.subtype} at {detail.area_id} · asset is {fmt.st(detail.asset_status)} · reported by {detail.reporter_name} · {fmt.dt(detail.created_at)}{detail.waiting_parts ? ' · WAITING FOR PARTS' : ''}</p>
        <h4>Next step</h4>
        {!pm && s === 'reported' && <div className="row"><input list="staff" placeholder="Assign to…" value={form.assignee || ''} onChange={(e) => setForm({ assignee: e.target.value })} /><datalist id="staff">{staff.map((p) => <option key={p.name} value={p.name} />)}</datalist>{btn('Assign', 'assign', { assignee: form.assignee }, ['admin', 'supervisor', 'repair'], !form.assignee)}</div>}
        {((!pm && s === 'assigned') || (pm && s === 'scheduled')) && <div className="row">{btn(pm ? 'Start maintenance' : 'Start repair', 'start')}</div>}
        {!pm && s === 'in_repair' && <><label>What was repaired?</label><input value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /><div className="row"><div><label>Spare parts used</label><input value={form.parts || ''} onChange={(e) => setForm({ ...form, parts: e.target.value })} /></div><div><label>Tests done</label><input value={form.tests || ''} onChange={(e) => setForm({ ...form, tests: e.target.value })} /></div></div>
          <div className="row">{btn(detail.waiting_parts ? 'Parts arrived' : 'Waiting for parts', 'waiting', { waiting: !detail.waiting_parts }, ['admin', 'supervisor', 'repair'])}{btn('Mark repaired', 'repaired', form, ['admin', 'supervisor', 'repair'], !(form.notes || '').trim())}</div></>}
        {pm && s === 'in_repair' && <div className="row">{btn('Function test done', 'test')}</div>}
        {pm && s === 'test' && <div className="row">{btn('QA release', 'release', {}, ['admin', 'supervisor', 'qc'])}</div>}
        {pm && s === 'qa_release' && <><div className="row"><div><label>Minutes spent</label><input type="number" value={form.minutes || ''} onChange={(e) => setForm({ ...form, minutes: e.target.value })} /></div><div><label>Parts cost</label><input type="number" value={form.cost || ''} onChange={(e) => setForm({ ...form, cost: e.target.value })} /></div></div><label>Findings</label><input value={form.findings || ''} onChange={(e) => setForm({ ...form, findings: e.target.value })} /><div className="row">{btn('Complete PM', 'close', form, ['admin', 'supervisor', 'operator', 'qc'])}</div></>}
        {!pm && s === 'awaiting_acceptance' && <><p>Repaired: {detail.repair_notes}{detail.parts ? ` · parts: ${detail.parts}` : ''}</p><div className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={(form.rating || 5) >= n ? 'on' : ''} onClick={() => setForm({ ...form, rating: n })}>★</button>)}</div>
          <div className="row">{btn('Accept · back in service', 'accept', { rating: form.rating || 5 }, ['admin', 'supervisor', 'operator', 'qc'])}</div><label>Not fixed? Reopen</label><div className="row"><input placeholder="Reason" value={form.reason || ''} onChange={(e) => setForm({ ...form, reason: e.target.value })} />{can('admin', 'supervisor', 'operator', 'qc') && <button disabled={!(form.reason || '').trim()} onClick={() => act('reopen', { reason: form.reason })}>Reopen</button>}</div></>}
        {s === 'closed' && <p className="muted">Closed {fmt.dt(detail.closed_at)}{detail.rating ? ` · rating ${detail.rating}/5` : ''}{detail.reopen_count ? ` · reopened ${detail.reopen_count}×` : ''}</p>}
        <h4>History</h4><div className="timeline">{detail.events.map((e: any, i: number) => (<div key={i}><time>{fmt.dt(e.at)}</time><span>{e.text}</span><small>{e.by_user}</small></div>))}</div>
      </>)}</section>
    </div>
    {defect && <Modal title="Report defect" onClose={() => setDefect(false)}><AssetPick onPick={(id) => { setDefect(false); setPicked(id); }} /></Modal>}
    {picked && <Defect asset={picked} onClose={() => setPicked('')} onDone={(m, b) => say(m, b)} />}
    {toast}
  </>);
}
function AssetPick({ onPick }: { onPick: (id: string) => void }) {
  const [id, setId] = useState(''), [err, setErr] = useState('');
  const go2 = async () => { const r = await fetch('/api/assets/' + encodeURIComponent(id.trim())); if (!r.ok) return setErr('Asset not found'); onPick((await r.json()).asset.id); };
  return (<><label>Scan or enter the trolley / bin ID</label><input autoFocus value={id} onChange={(e) => setId(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go2()} />{err && <p className="red">{err}</p>}<div className="row"><button className="pri" onClick={go2}>Next</button></div></>);
}
