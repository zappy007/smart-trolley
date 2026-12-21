import { useEffect, useState } from 'react';
import { useLive } from './live';
import Tabs from './Tabs';

const hm = (t: string) => t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';

export default function Outbound() {
  const [f, setF] = useState<any>({ asset_id: '', to_area: '', part_no: '', batch: '', qty: '' });
  const [chk, setChk] = useState<any>(null), [msg, setMsg] = useState('');
  const { data: dest } = useLive<any[]>('/api/destinations'), { data: prods } = useLive<any[]>('/api/products');
  const { data: list } = useLive<any>('/api/outbound/today', ['movements', 'assets']);
  const set = (k: string, v: string) => setF((p: any) => ({ ...p, [k]: v }));
  useEffect(() => {
    if (!f.asset_id) return setChk(null);
    const t = setTimeout(() => fetch('/api/outbound/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(f) }).then((r) => r.json()).then(setChk), 300);
    return () => clearTimeout(t);
  }, [f]);
  const submit = async () => {
    const r = await fetch('/api/outbound', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...f, by: 'operator' }) });
    const d = await r.json(); setMsg(r.ok ? (d.status === 'awaiting_approval' ? 'Sent for approval' : `${d.asset_id} departed`) : d.error);
    if (r.ok) setF({ asset_id: '', to_area: '', part_no: '', batch: '', qty: '' });
  };
  const approve = (id: number) => fetch(`/api/movements/${id}/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const pct = chk?.capacityPct ?? 0;
  return (<>
    <header><div><span className="eyebrow">04 — Operate</span><h2>Outbound · record departure</h2><p>Scan, check the load, pick a destination. Plant rules are checked before release.</p></div></header>
    <Tabs at="move" />
    <div className="two">
      <section><h3>Record departure</h3>
        <label>Trolley / bin ID</label><input value={f.asset_id} onChange={(e) => set('asset_id', e.target.value.toUpperCase())} placeholder="TR-0003" />
        <label>Destination</label><select value={f.to_area} onChange={(e) => set('to_area', e.target.value)}><option value="">Choose…</option>{dest?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <label>Product</label><select value={f.part_no} onChange={(e) => set('part_no', e.target.value)}><option value="">Choose…</option>{prods?.map((p) => <option key={p.part_no} value={p.part_no}>{p.part_no} · {p.name}</option>)}</select>
        <div className="row"><div><label>Batch</label><input value={f.batch} onChange={(e) => set('batch', e.target.value)} /></div><div><label>Quantity</label><input type="number" value={f.qty} onChange={(e) => set('qty', e.target.value)} /></div></div>
        {chk?.asset !== undefined || chk ? <div className="cap"><div style={{ width: Math.min(100, pct) + '%', background: pct > 100 ? 'var(--danger)' : pct > 90 ? 'var(--warn)' : 'var(--accent)' }} /><small>Capacity used {pct}%</small></div> : null}
        <h4>Plant rule check</h4>
        {chk?.results.map((r: any, i: number) => <div key={i} className={'rule ' + r.level}><b>{r.level}</b> {r.text}</div>)}
        {chk?.needsApproval && <div className="rule WARN"><b>APPROVAL</b> Leaves the plant; a supervisor must approve</div>}
        <div className="row"><button className="pri" disabled={!chk || chk.block} onClick={submit}>{chk?.needsApproval ? 'Request approval' : 'Record departure'}</button></div>
        {msg && <p><b>{msg}</b></p>}
      </section>
      <section><h3>Departures today</h3>
        {list && <div className="kp"><div>Sent<b>{list.sent}</b></div><div>Received<b>{list.received}</b></div><div>Overdue<b className="red">{list.overdue}</b></div><div>Waiting approval<b>{list.waiting}</b></div></div>}
        <table><thead><tr><th>Trolley</th><th>To</th><th>Expected</th><th>Status</th></tr></thead><tbody>
          {list?.rows.map((m: any) => (<tr key={m.id}><td>{m.asset_id}</td><td>{m.to_area}</td><td>{hm(m.expected_at)}</td>
            <td><span className={'pill st-' + m.shown}>{m.shown.replace('_', ' ')}</span>{m.shown === 'awaiting_approval' && <button onClick={() => approve(m.id)}>Approve</button>}</td></tr>))}
        </tbody></table>
      </section>
    </div>
  </>);
}
