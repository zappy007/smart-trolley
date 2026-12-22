import { useEffect, useState } from 'react';
import { jget, jpost } from './api';
import { Modal } from './ui';

export default function Defect({ asset, onClose, onDone }: { asset: string; onClose: () => void; onDone: (m: string, bad?: boolean) => void }) {
  const [codes, setCodes] = useState<any[]>([]), [f, setF] = useState<any>({ severity: 'major', ng_code: '', issue: '', kind: 'ng' }), [err, setErr] = useState('');
  useEffect(() => { jget('/api/rejection-codes').then((c) => setCodes(c.filter((x: any) => 'TBL'.includes(x.kind)))); }, []);
  const send = async () => {
    const r = await jpost('/api/tickets', { ...f, asset_id: asset }); if (!r.ok) return setErr(r.data.error);
    onDone(r.queued ? r.data.error : `Defect reported · MT-${1000 + r.data.id}`); onClose();
  };
  return (<Modal title={`Report defect · ${asset}`} onClose={onClose}>
    <label>Defect type</label><select value={f.ng_code} onChange={(e) => setF({ ...f, ng_code: e.target.value })}><option value="">Choose…</option>{codes.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}</select>
    <label>Severity</label><div className="judge">{[['minor', 'Minor', 'Stays in service, fix soon'], ['major', 'Major', 'Out of service now'], ['critical', 'Critical', 'Safety risk, urgent']].map(([k, t, s]) => (
      <label key={k} className={f.severity === k ? 'on' : ''}><input type="radio" checked={f.severity === k} onChange={() => setF({ ...f, severity: k })} /><b>{t}</b><small>{s}</small></label>))}
      <label className={f.kind === 'breakdown' ? 'on' : ''}><input type="checkbox" checked={f.kind === 'breakdown'} onChange={(e) => setF({ ...f, kind: e.target.checked ? 'breakdown' : 'ng' })} /><b>Breakdown</b><small>Stopped working mid-use</small></label></div>
    <label>What is wrong?</label><input value={f.issue} onChange={(e) => setF({ ...f, issue: e.target.value })} placeholder="e.g. front-left castor jammed" />
    {err && <p className="red">{err}</p>}
    <div className="row"><button onClick={onClose}>Cancel</button><button className="pri" disabled={!f.ng_code} onClick={send}>Report defect</button></div>
  </Modal>);
}
