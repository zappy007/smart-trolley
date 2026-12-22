import { useState } from 'react';
import { useLive } from './live';
import { download, fmt, go } from './api';
import { Header, Pill } from './ui';

const ST = ['in_transit', 'awaiting_approval', 'received', 'hold', 'rejected'];
export default function Movements() {
  const [f, setF] = useState<any>({ q: '', status: '', type: '', area: '', from: '', to: '', page: 1 });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '').map(([k, v]: any) => [k, v])).toString();
  const { data } = useLive<any>('/api/movements?limit=25&' + qs, ['movements']); const { data: areas } = useLive<any[]>('/api/areas');
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v, page: k === 'page' ? v : 1 }));
  return (<>
    <Header eyebrow="Operate" title="Movement history" sub="Every departure and receipt, with who did it and what the check found." actions={<button onClick={() => download('/api/export/movements?format=xlsx', 'movements.xlsx')}>Export Excel</button>} />
    <section>
      <div className="filters">
        <input placeholder="Search ID, part, batch, user…" value={f.q} onChange={(e) => set('q', e.target.value)} style={{ maxWidth: 240 }} />
        <select value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">All statuses</option>{ST.map((s) => <option key={s} value={s}>{fmt.st(s)}</option>)}</select>
        <select value={f.type} onChange={(e) => set('type', e.target.value)}><option value="">All movement types</option><option value="internal">Internal</option><option value="external">Outside plant</option><option value="return">Return</option></select>
        <select value={f.area} onChange={(e) => set('area', e.target.value)}><option value="">All locations</option>{areas?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <label className="inl">From <input type="date" value={f.from} onChange={(e) => set('from', e.target.value)} /></label><label className="inl">To <input type="date" value={f.to} onChange={(e) => set('to', e.target.value ? e.target.value + 'T23:59:59' : '')} /></label>
        <span className="muted">{data ? `${data.total} movements` : ''}</span>
      </div>
      <table><thead><tr><th>Asset</th><th>Route</th><th>Load</th><th>Departed</th><th>Received</th><th>Status</th><th>By</th><th>Result</th></tr></thead><tbody>
        {data?.rows.map((m: any) => (<tr key={m.id} className="click" onClick={() => go('scan/' + m.asset_id)}><td>{m.asset_id}</td><td>{m.from_area} → {m.to_area}</td><td>{m.part_no ? `${m.part_no} ×${m.qty}` : '—'}{m.batch ? <small className="muted">{m.batch}</small> : null}</td>
          <td>{fmt.dt(m.departed_at)}</td><td>{fmt.dt(m.received_at)}</td><td><Pill s={m.status}>{fmt.st(m.status)}</Pill></td><td>{m.departed_by}</td><td>{m.judgement ? `${m.judgement}${m.code ? ' · ' + m.code : ''}` : ''}</td></tr>))}
      </tbody></table>
      {data && !data.rows.length && <p className="muted">No movements match these filters.</p>}
      {data && <div className="pager"><button disabled={f.page <= 1} onClick={() => set('page', f.page - 1)}>Previous</button><span>Page {data.page} of {data.pages}</span><button disabled={f.page >= data.pages} onClick={() => set('page', f.page + 1)}>Next</button></div>}
    </section></>);
}
