import { useState } from 'react';
import { useLive } from './live';

const ago = (t: string) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function Scan() {
  const [id, setId] = useState(''), [card, setCard] = useState<any>(null), [err, setErr] = useState('');
  const { data: r } = useLive<any>('/api/scans/recent', ['scans', 'assets']);
  const find = async (v = id) => {
    setErr(''); const res = await fetch('/api/assets/' + encodeURIComponent(v.trim()));
    if (!res.ok) { setCard(null); setErr('Asset not found: ' + v); return; } setCard(await res.json()); setId(v);
  };
  const a = card?.asset, o = card?.open;
  return (<>
    <header><div><span className="eyebrow">03 — Operate</span><h2>Scan trolley / bin</h2><p>Identify an asset by its QR label, RFID tag or permanent ID.</p></div></header>
    <div className="two">
      <section><h3>Scan</h3>
        <label>Trolley / bin ID</label>
        <div className="row"><input value={id} onChange={(e) => setId(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && find()} placeholder="e.g. TR-0003 or tag E200-3412-0003" autoFocus />
          <button className="pri" onClick={() => find()}>Find asset</button></div>
        {err && <p className="red">{err}</p>}
        <h4>Recent scans</h4>
        <table><tbody>{r?.recent.map((s: any, i: number) => (<tr key={i} onClick={() => find(s.asset_id)} className="click"><td>{s.asset_id}</td><td>{s.ok ? s.status : 'not found'}</td><td>{s.area_id}</td><td>{ago(s.at)}</td></tr>))}</tbody></table>
        {r && <small>Scans today: {r.today.total} · first-try failures {r.today.total ? Math.round((r.today.failed / r.today.total) * 100) : 0}%</small>}
      </section>
      <section>{!a ? <p className="muted">Scan or enter an ID to see the asset card.</p> : (<>
        <h3>{a.id} <span className={'pill st-' + a.status}>{a.status.replace('_', ' ')}</span></h3>
        <p>{a.subtype} · capacity {a.capacity} · tag {a.tag}</p>
        {o && <p className={o.late_min > 0 ? 'red' : ''}>{o.from_area} → {o.to_area} · expected {ago(o.expected_at)}{o.late_min > 0 ? ` · overdue ${o.late_min} min` : ''}</p>}
        <p>Load {a.load_qty} / {a.capacity}{a.part_no ? ` · ${a.part_no}` : ''}{a.batch ? ` · ${a.batch}` : ''} · at {a.area_id}</p>
        <div className="row">{card.actions.map((x: string) => <button key={x} onClick={async () => { if (x === 'Record departure') location.hash = 'move'; if (x === 'Confirm arrival') location.hash = 'inbound'; if (x.startsWith('Unload')) { await fetch(`/api/assets/${a.id}/unload`, { method: 'POST' }); find(a.id); } }}>{x}</button>)}</div>
        <h4>Last movements</h4>
        <table><tbody>{card.last.map((m: any) => (<tr key={m.id}><td>{m.departed_at ? ago(m.departed_at) : '—'}</td><td>{m.from_area} → {m.to_area}</td><td>{m.departed_by}</td><td>{m.status}</td></tr>))}</tbody></table>
      </>)}</section>
    </div>
  </>);
}
