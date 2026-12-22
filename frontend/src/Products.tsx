import { useState } from 'react';
import { useLive } from './live';
import { jpost } from './api';
import { Header, useToast } from './ui';
import { ScanButton } from './Camera';

export default function Products() {
  const { data: use } = useLive<any[]>('/api/products/in-use', ['assets']); const { data: parts } = useLive<any[]>('/api/products', ['assets']);
  const [f, setF] = useState<any>({ asset_id: '', part_no: '', batch: '', result: 'verify' }), [res, setRes] = useState<any>(null), { toast, say } = useToast();
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }));
  const run = async () => { const r = await jpost('/api/loads/verify', f); if (!r.ok) { setRes(null); return say(r.data.error, true); } setRes(r.data); say(r.queued ? r.data.error : f.result === 'hold' ? 'Load put on QC hold' : f.result === 'accept' ? 'Load accepted' : r.data.match ? 'Load matches' : 'Load does NOT match', !r.data.match && f.result !== 'hold'); };
  return (<>
    <Header eyebrow="Operate" title="Products & materials" sub="Check that the part and batch on a trolley or bin are the ones that should be there, and see which parts are in use." />
    <div className="two"><section><h3>Verify a load</h3>
      <ScanButton onResult={(t) => set('asset_id', t.toUpperCase())} /><label>Trolley / bin ID</label><input value={f.asset_id} onChange={(e) => set('asset_id', e.target.value.toUpperCase())} />
      <label>Part scanned</label><select value={f.part_no} onChange={(e) => set('part_no', e.target.value)}><option value="">Select part</option>{parts?.map((p) => <option key={p.part_no} value={p.part_no}>{p.part_no} · {p.name}</option>)}</select>
      <label>Batch scanned</label><input value={f.batch} onChange={(e) => set('batch', e.target.value)} />
      <label>Inspection result</label><select value={f.result} onChange={(e) => set('result', e.target.value)}><option value="verify">Verify only</option><option value="accept">Accept the load</option><option value="hold">Put on QC hold</option></select>
      <div className="row"><button className="pri" disabled={!f.asset_id} onClick={run}>Verify / save inspection</button></div>
      {res && <div className={'cap ' + (res.match ? '' : 'bad')}><b>{res.match ? 'Match' : 'Mismatch'}</b> · on the trolley: {res.expected.part_no}, batch {res.expected.batch || '—'}, qty {res.expected.qty} at {res.expected.area}<br />Part {res.partOk ? 'OK' : 'WRONG'} · Batch {res.batchOk ? 'OK' : 'WRONG'}</div>}
    </section>
    <section><h3>Parts in use</h3><table><thead><tr><th>Part</th><th>Category</th><th>Containers</th><th>Quantity</th><th>Locations</th></tr></thead><tbody>
      {use?.map((p) => <tr key={p.part_no}><td>{p.part_no}<small className="muted">{p.name}</small></td><td>{p.category}</td><td>{p.containers}</td><td>{p.qty} {p.unit}</td><td>{p.locations}</td></tr>)}</tbody></table>
      {use && !use.length && <p className="muted">No part is loaded on any trolley or bin right now.</p>}</section></div>{toast}</>);
}
