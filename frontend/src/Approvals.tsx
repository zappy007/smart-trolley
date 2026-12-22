import { useState } from 'react';
import { useLive } from './live';
import { fmt, go, jpost } from './api';
import { Header, Pill, useToast } from './ui';

export default function Approvals({ role }: { role: string }) {
  const { data } = useLive<any>('/api/approvals', ['movements']); const { toast, say } = useToast(); const [why, setWhy] = useState<Record<number, string>>({});
  const can = ['admin', 'supervisor'].includes(role);
  const act = async (id: number, a: 'approve' | 'reject') => { const r = await jpost(`/api/movements/${id}/${a}`, a === 'reject' ? { reason: why[id] } : {}); say(r.ok ? (a === 'approve' ? 'Approved. The trolley is now in transit' : 'Rejected') : r.data.error, !r.ok); };
  return (<>
    <Header eyebrow="Operate" title="Approvals" sub="Moves outside the plant wait here until a supervisor approves them. The trolley does not leave until then." />
    <div className="two wide"><section><h3>Waiting for approval <span className="pill">{data?.pending.length ?? 0}</span></h3>
      {data?.pending.map((m: any) => (<div key={m.id} className="apcard"><div className="hl"><b className="link" onClick={() => go('scan/' + m.asset_id)}>{m.asset_id}</b><small className="muted">{m.subtype} · requested {fmt.dt(m.created_at)} by {m.departed_by}</small></div>
        <p>{m.from_area} → <b>{m.to_area}</b>{m.to_detail ? ` (${m.to_detail})` : ''} · {m.part_no ? `${m.part_no} ×${m.qty}${m.batch ? ' · batch ' + m.batch : ''}` : 'empty'}</p>
        {can ? <div className="row"><input placeholder="Reason (needed to reject)" value={why[m.id] || ''} onChange={(e) => setWhy({ ...why, [m.id]: e.target.value })} /><button className="pri" onClick={() => act(m.id, 'approve')}>Approve</button><button disabled={!(why[m.id] || '').trim()} onClick={() => act(m.id, 'reject')}>Reject</button></div> : <small className="muted">Only a supervisor can decide.</small>}</div>))}
      {data && !data.pending.length && <p className="muted">Nothing is waiting.</p>}</section>
    <section><h3>Recently decided</h3><table><tbody>{data?.decided.map((m: any) => (<tr key={m.id}><td>{m.asset_id}</td><td>{m.to_area}</td><td><Pill s={m.status}>{m.status === 'rejected' ? 'Rejected' : 'Approved'}</Pill></td><td className="muted">{m.approved_by}{m.remarks ? ` · ${m.remarks}` : ''}</td></tr>))}</tbody></table>
      {data && !data.decided.length && <p className="muted">No decisions in the last 7 days.</p>}</section></div>{toast}</>);
}
