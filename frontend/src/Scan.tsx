import { useEffect, useState } from 'react';
import { useLive } from './live';
import { fmt, go, jpost } from './api';
import { ScanButton } from './Camera';
import { Header, Pill, useToast } from './ui';
import Defect from './Defect';

export default function Scan({ arg }: { arg?: string }) {
  const [id, setId] = useState(arg || ''), [card, setCard] = useState<any>(null), [err, setErr] = useState(''), [defect, setDefect] = useState(false), [qr, setQr] = useState('');
  const { data: r } = useLive<any>('/api/scans/recent', ['scans', 'assets']);
  const { toast, say } = useToast();
  const find = async (v = id) => {
    setErr(''); setQr(''); const res = await fetch('/api/assets/' + encodeURIComponent(v.trim()));
    if (!res.ok) { setCard(null); setErr('Asset not found: ' + v); return; } const d = await res.json(); setCard(d); setId(d.asset.id);
    fetch(`/api/assets/${d.asset.id}/label.svg`).then((x) => x.text()).then(setQr);
  };
  useEffect(() => { if (arg) find(arg); }, [arg]);
  const act = async (x: string) => {
    const a = card.asset;
    if (x === 'Record departure') return go('move'); if (x === 'Confirm arrival') return go('inbound');
    if (x === 'Report defect') return setDefect(true);
    if (x.startsWith('Unload')) { const r = await jpost(`/api/assets/${a.id}/unload`); say(r.ok ? 'Unloaded. Asset is available.' : r.data.error, !r.ok); find(a.id); }
    if (x === 'QC accept' || x === 'QC reject') { const r = await jpost(`/api/assets/${a.id}/release`, { action: x === 'QC accept' ? 'accept' : 'reject' }); say(r.ok ? 'QC decision saved' : r.data.error, !r.ok); find(a.id); }
  };
  const a = card?.asset, o = card?.open, acts: string[] = a ? [...card.actions, ...(a.status === 'hold' ? ['QC accept', 'QC reject'] : [])].filter((x: string) => x !== 'Verify load') : [];
  return (<>
    <Header eyebrow="03 — Operate" title="Scan trolley / bin" sub="Identify an asset by its QR label, RFID tag or permanent ID." />
    <div className="two">
      <section><h3>Scan</h3>
        <label>Trolley / bin ID</label>
        <div className="row"><ScanButton onResult={(t) => { setId(t); find(t); }} /></div>
        <div className="row"><input value={id} onChange={(e) => setId(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && find()} placeholder="e.g. TR-0003 or tag E200-3412-0003" autoFocus />
          <button className="pri" onClick={() => find()}>Find asset</button></div>
        {err && <p className="red">{err}</p>}
        <h4>Recent scans</h4>
        <table><tbody>{r?.recent.map((s: any, i: number) => (<tr key={i} onClick={() => find(s.asset_id)} className="click"><td>{s.asset_id}</td><td>{s.ok ? fmt.st(s.status) : 'not found'}</td><td>{s.area_id}</td><td>{fmt.hm(s.at)}</td></tr>))}</tbody></table>
        {r && <small className="muted">Scans today: {r.today.total} · first-try failures {r.today.total ? Math.round((r.today.failed / r.today.total) * 100) : 0}%</small>}
      </section>
      <section>{!a ? <p className="muted">Scan or enter an ID to see the asset card.</p> : (<>
        <div className="cardtop"><div><h3>{a.id} <Pill s={a.status}>{fmt.st(a.status)}</Pill></h3>
          <p>{a.subtype} · capacity {a.capacity} · tag {a.tag}</p></div>{qr && <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} />}</div>
        {o && <p className={o.late_min > 0 ? 'red' : ''}>{o.from_area} → {o.to_area} · expected {fmt.hm(o.expected_at)}{o.late_min > 0 ? ` · overdue ${o.late_min} min` : ''}</p>}
        <p>Load {a.load_qty} / {a.capacity}{a.part_no ? ` · ${a.part_no}` : ''}{a.batch ? ` · ${a.batch}` : ''} · at {a.area_id} · {a.last_check_result ? `last check ${a.last_check_result}` : 'not checked this shift'}</p>
        <div className="row wrap">{acts.map((x) => <button key={x} onClick={() => act(x)}>{x}</button>)}</div>
        <h4>Last movements</h4>
        <table><tbody>{card.last.map((m: any) => (<tr key={m.id}><td>{fmt.dt(m.departed_at)}</td><td>{m.from_area} → {m.to_area}</td><td>{m.departed_by}</td><td>{m.status}</td></tr>))}</tbody></table>
      </>)}</section>
    </div>
    {defect && a && <Defect asset={a.id} onClose={() => setDefect(false)} onDone={(m, b) => { say(m, b); find(a.id); }} />}
    {toast}
  </>);
}
