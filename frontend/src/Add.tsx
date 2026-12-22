import { useEffect, useState } from 'react';
import { fmt, jpost } from './api';
import { Header, useToast } from './ui';
import { useLive } from './live';

const SUB: Record<string, string[]> = { trolley: ['Kitting', 'WIP rack', 'FG cart'], bin: ['Bin'] };
const CHECKS: [string, string][] = [['tag_reads', 'RFID tag reads at the gate'], ['wheels', 'Wheels roll freely, brakes hold'], ['frame', 'Frame and welds intact'], ['label', 'QR label printed and fixed']];
export default function Add() {
  const [f, setF] = useState<any>({ type: 'trolley', subtype: 'Kitting', area_id: 'STORES', capacity: 12, max_load_kg: 150, pm_interval_days: 30, model: '', supplier: '', cost_centre: '', purchase_date: '', notes: '' });
  const [created, setCreated] = useState<any>(null), [qr, setQr] = useState(''), [chk, setChk] = useState<any>({}), [err, setErr] = useState('');
  const { data: areas } = useLive<any[]>('/api/areas'); const { toast, say } = useToast();
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }));
  useEffect(() => { if (created) fetch(`/api/assets/${created.id}/label.svg`).then((r) => r.text()).then(setQr); }, [created?.id]);
  const create = async () => { setErr(''); const r = await jpost('/api/assets', f); if (!r.ok) return setErr(r.data.error); setCreated(r.data); setChk({}); say(`Registered ${r.data.id}. Complete commissioning to put it in service.`); };
  const commission = async () => { const r = await jpost(`/api/assets/${created.id}/commission`, { checks: chk }); if (!r.ok) return say(r.data.error, true); setCreated(r.data); say(`${r.data.id} is in service (available at ${r.data.area_id})`); };
  const all = CHECKS.every(([k]) => chk[k]);
  return (<>
    <Header eyebrow="10 — Admin" title="Add new trolley / bin" sub="Register the asset, print its label, run the commissioning check, then it appears as Available." />
    <div className="two">
      <section><h3>1 · Details</h3>
        <label>Asset type</label><div className="seg">{['trolley', 'bin'].map((t) => <button key={t} className={f.type === t ? 'on' : ''} onClick={() => setF({ ...f, type: t, subtype: SUB[t][0], capacity: t === 'bin' ? 40 : 12, max_load_kg: t === 'bin' ? 25 : 150 })}>{t}</button>)}</div>
        <div className="row"><div><label>Subtype</label><select value={f.subtype} onChange={(e) => set('subtype', e.target.value)}>{SUB[f.type].map((s) => <option key={s}>{s}</option>)}</select></div>
          <div><label>Home area</label><select value={f.area_id} onChange={(e) => set('area_id', e.target.value)}>{areas?.filter((a) => a.kind !== 'external').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div></div>
        <div className="row"><div><label>Capacity (containers)</label><input type="number" value={f.capacity} onChange={(e) => set('capacity', e.target.value)} /></div><div><label>Max load (kg)</label><input type="number" value={f.max_load_kg} onChange={(e) => set('max_load_kg', e.target.value)} /></div></div>
        <div className="row"><div><label>Model</label><input value={f.model} onChange={(e) => set('model', e.target.value)} /></div><div><label>Supplier</label><input value={f.supplier} onChange={(e) => set('supplier', e.target.value)} /></div></div>
        <div className="row"><div><label>Cost centre</label><input value={f.cost_centre} onChange={(e) => set('cost_centre', e.target.value)} /></div><div><label>Purchase date</label><input type="date" value={f.purchase_date} onChange={(e) => set('purchase_date', e.target.value)} /></div>
          <div><label>PM every (days)</label><select value={f.pm_interval_days} onChange={(e) => set('pm_interval_days', e.target.value)}><option value="7">7 · weekly</option><option value="30">30 · monthly</option><option value="90">90 · quarterly</option></select></div></div>
        <label>RFID tag (optional, auto if empty)</label><input value={f.tag || ''} onChange={(e) => set('tag', e.target.value)} placeholder="E200-…" />
        {err && <p className="red">{err}</p>}<div className="row"><button className="pri" onClick={create}>Register asset</button></div>
      </section>
      <section><h3>2 · Label and commissioning</h3>
        {!created ? <p className="muted">Register the asset first. Its ID, QR label and commissioning checklist appear here.</p> : (<>
          <div className="labelcard printable"><div className="qr big" dangerouslySetInnerHTML={{ __html: qr }} /><div><b className="lid">{created.id}</b><small>{created.subtype} · {created.type}</small><small>{created.tag}</small></div></div>
          <div className="row"><button onClick={() => window.print()}>Print label</button></div>
          {created.status === 'inactive' ? (<><h4>Commissioning check</h4>
            {CHECKS.map(([k, t]) => <label key={k} className="chk"><input type="checkbox" checked={!!chk[k]} onChange={(e) => setChk({ ...chk, [k]: e.target.checked })} />{t}</label>)}
            <div className="row"><button className="pri" disabled={!all} onClick={commission}>Commission · put in service</button></div></>)
            : <p><b>{created.id}</b> is in service. Status <b>{fmt.st(created.status)}</b>, next PM {fmt.d(created.next_pm_at)}.</p>}
        </>)}
      </section>
    </div>{toast}
  </>);
}
