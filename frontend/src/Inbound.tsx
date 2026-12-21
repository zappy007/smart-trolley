import { useEffect, useState } from 'react';
import { useLive } from './live';
import Tabs from './Tabs';

const hm = (t: string) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const J = [['accept', 'Accept', 'All checks pass'], ['deviation', 'Accept with deviation', 'Use load, record issue'], ['hold', 'Hold', 'Quarantine until QC decides'], ['reject', 'Reject', 'Return to sender']];
const quick = ['RJ-Q01', 'RJ-Q02', 'RJ-P01', 'RJ-B02', 'RJ-T01', 'RJ-R01'];

export default function Inbound() {
  const [area, setArea] = useState(''), [sel, setSel] = useState<any>(null), [f, setF] = useState<any>({}), [chk, setChk] = useState<any>(null);
  const [j, setJ] = useState('accept'), [code, setCode] = useState(''), [rem, setRem] = useState(''), [msg, setMsg] = useState('');
  const { data: dest } = useLive<any[]>('/api/destinations'), { data: codes } = useLive<any[]>('/api/rejection-codes');
  const { data: arr } = useLive<any>('/api/inbound/arriving' + (area ? '?area=' + area : ''), ['movements', 'assets']);
  const pick = (m: any) => { setSel(m); setF({ counted_qty: m.qty, scanned_part: m.part_no || '', scanned_batch: m.batch || '', condition_ok: true, visual_ok: true, at_area: m.to_area }); setMsg(''); setCode(''); setRem(''); };
  useEffect(() => {
    if (!sel) return setChk(null);
    const t = setTimeout(() => fetch('/api/inbound/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ movement_id: sel.id, ...f }) })
      .then((r) => r.json()).then((d) => { setChk(d); setJ(d.suggestion.judgement); setCode(d.suggestion.code || ''); }), 250);
    return () => clearTimeout(t);
  }, [sel, f]);
  const confirm = async () => {
    const r = await fetch('/api/inbound/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ movement_id: sel.id, ...f, judgement: j, code, remarks: rem, by: 'receiver' }) });
    const d = await r.json(); setMsg(r.ok ? `${sel.asset_id}: ${d.judgement}${d.code ? ' · ' + d.code : ''}${d.assetFault ? ' · repair ticket opened' : ''}` : d.error);
    if (r.ok) setSel(null);
  };
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }));
  const jd = arr?.judged;
  return (<>
    <header><div><span className="eyebrow">05 — Operate</span><h2>Inbound · receipt &amp; judgement</h2><p>Scan what arrives, run the receipt checks in order, and confirm one of four judgements.</p></div></header>
    <Tabs at="inbound" />
    <div className="two">
      <section><h3>Arriving {arr && <span className="pill">{arr.awaiting} waiting</span>}</h3>
        <select value={area} onChange={(e) => { setArea(e.target.value); setSel(null); }}><option value="">All locations</option>{dest?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <table><thead><tr><th>Asset</th><th>From</th><th>To</th><th>ETA</th></tr></thead><tbody>
          {arr?.rows.map((m: any) => (<tr key={m.id} className={'click' + (sel?.id === m.id ? ' sel' : '')} onClick={() => pick(m)}><td>{m.asset_id}</td><td>{m.from_area}</td><td>{m.to_area}</td>
            <td className={m.late_min > 0 ? 'red' : ''}>{m.late_min > 0 ? `+${m.late_min} min` : hm(m.expected_at)}</td></tr>))}
        </tbody></table>
        {jd && <><h4>Judged today{area ? ' at this point' : ''}</h4><div className="kp"><div>Accept<b>{jd.accept}</b></div><div>Deviation<b>{jd.deviation}</b></div><div>Hold<b>{jd.hold}</b></div><div>Reject<b className="red">{jd.reject}</b></div></div></>}
      </section>
      <section>{!sel ? <p className="muted">{msg ? <b>{msg}</b> : 'Select an arriving trolley or bin to start the receipt.'}</p> : (<>
        <h3>Receipt · {sel.asset_id} <span className="pill">{sel.type}</span></h3>
        {chk && <p className="muted">Sender {chk.expected.from} · {chk.expected.by} · expected {chk.expected.part_no || '—'} · {chk.expected.batch || 'no batch'} · {chk.expected.qty} pcs</p>}
        <div className="row"><div><label>Scanned at</label><select value={f.at_area} onChange={(e) => set('at_area', e.target.value)}>{dest?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
          <div><label>Counted quantity</label><input type="number" value={f.counted_qty} onChange={(e) => set('counted_qty', e.target.value)} /></div></div>
        <div className="row"><div><label>Part scanned</label><input value={f.scanned_part} onChange={(e) => set('scanned_part', e.target.value)} /></div><div><label>Batch scanned</label><input value={f.scanned_batch} onChange={(e) => set('scanned_batch', e.target.value)} /></div></div>
        <div className="row"><label className="chk"><input type="checkbox" checked={f.condition_ok} onChange={(e) => set('condition_ok', e.target.checked)} /> Asset condition OK</label>
          <label className="chk"><input type="checkbox" checked={f.visual_ok} onChange={(e) => set('visual_ok', e.target.checked)} /> Visual quality OK</label></div>
        <h4>Receipt checks</h4>
        {chk?.results.map((r: any, i: number) => <div key={i} className={'rule ' + (r.level === 'FAIL' ? 'BLOCK' : r.level)}><b>{r.level}</b>{r.text}</div>)}
        {chk && <p className="sug">System suggests: <b>{chk.suggestion.judgement.toUpperCase()}</b>{chk.suggestion.reason ? ' · ' + chk.suggestion.reason : ''}</p>}
        <h4>Judgement</h4>
        <div className="judge">{J.map(([k, t, s]) => <label key={k} className={j === k ? 'on' : ''}><input type="radio" checked={j === k} onChange={() => setJ(k)} /><b>{t}</b><small>{s}</small></label>)}</div>
        {j !== 'accept' && <><label>Rejection / deviation type</label>
          <select value={code} onChange={(e) => setCode(e.target.value)}><option value="">Choose…</option>{codes?.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}</select>
          <div className="quick">{quick.map((c) => <button key={c} className={code === c ? 'on' : ''} onClick={() => setCode(c)}>{c}</button>)}</div></>}
        <label>Remarks</label><input value={rem} onChange={(e) => setRem(e.target.value)} placeholder="e.g. 2 pcs short; Stores informed" />
        <div className="row"><button className="pri" disabled={j !== 'accept' && !code} onClick={confirm}>Confirm judgement</button></div>
        {msg && <p><b>{msg}</b></p>}
      </>)}</section>
    </div>
  </>);
}
