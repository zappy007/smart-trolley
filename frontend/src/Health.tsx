import { useEffect, useState } from 'react';
import { useLive } from './live';
import { fmt, jget, jpost } from './api';
import { Bar, Header, Stat, useToast } from './ui';

export default function Health({ role }: { role: string }) {
  const { data: d } = useLive<any>('/api/health-check/overview', ['health', 'assets']);
  const [area, setArea] = useState(''), [q, setQ] = useState(''), [pend, setPend] = useState<any[]>([]), [sel, setSel] = useState<any>(null), [items, setItems] = useState<any>({}), [codes, setCodes] = useState<any[]>([]);
  const [ng, setNg] = useState<any>({ severity: 'major', ng_code: '', note: '' }), [mode, setMode] = useState<'ok' | 'ng'>('ok');
  const { toast, say } = useToast(); const boss = ['admin', 'supervisor'].includes(role);
  const reload = () => jget('/api/health-check/pending?' + new URLSearchParams({ ...(area && { area }), ...(q && { q }) })).then(setPend);
  useEffect(() => { reload(); }, [area, q, d?.totals?.done]);
  useEffect(() => { jget('/api/rejection-codes').then((c) => setCodes(c.filter((x: any) => 'TBL'.includes(x.kind)))); }, []);
  const pick = (a: any) => { setSel(a); setMode('ok'); setItems(Object.fromEntries((d?.checklist || []).map(([k]: any) => [k, true]))); setNg({ severity: 'major', ng_code: '', note: '' }); };
  const submit = async (result: 'OK' | 'NG') => {
    const r = await jpost('/api/health-check', { asset_id: sel.id, result, items, ...(result === 'NG' ? ng : {}) });
    if (!r.ok) return say(r.data.error, true);
    say(r.queued ? r.data.error : result === 'OK' ? `${sel.id} OK` : `${sel.id} NG · repair ticket MT-${1000 + (r.data.ticket_id || 0)} opened`); setSel(null);
  };
  const bulk = async (a: string) => { if (!confirm(`Mark every unchecked asset in ${a} as OK?`)) return; const r = await jpost('/api/health-check/bulk-ok', { area: a }); say(`${r.data.marked} assets marked OK`); };
  const sign = async () => { const left = d.totals.pending; if (!confirm(left ? `${left} assets are still unchecked and will be listed as “not found / not checked”. Sign off the shift anyway?` : 'Sign off this shift?')) return; const r = await jpost('/api/health-check/signoff'); say(r.ok ? 'Shift signed off' : r.data.error, !r.ok); };
  if (!d) return <p>Loading…</p>; const t = d.totals, pct = t.total ? Math.round((t.done / t.total) * 100) : 0;
  return (<>
    <Header eyebrow="06 — Operate" title="Daily health check" sub={`Shift ${d.shift} · ${d.date} · target ${'07:30'}. Check every trolley and bin once per shift. A major or critical defect takes it out of service and opens a repair ticket.`}
      actions={boss && <button className="pri" onClick={sign} disabled={!!d.session?.signed_off_at}>{d.session?.signed_off_at ? `Signed off by ${d.session.signed_off_by}` : 'Sign off shift'}</button>} />
    <div className="tiles four">
      <Stat label="Checked" value={`${t.done} / ${t.total}`} sub={`${pct}% of the fleet in scope`} /><Stat label="OK" value={t.ok} c="var(--c1)" sub="No defect" />
      <Stat label="NG" value={t.ng} c="var(--c4)" sub="Repair tickets opened" warn={t.ng > 0} /><Stat label="Still to check" value={t.pending} c={t.pending ? 'var(--c2)' : undefined} sub="Not yet scanned this shift" /></div>
    <div className="two">
      <section><h3>Progress by area</h3>
        {d.areas.map((a: any) => (<div key={a.id} className="harea"><div className="hl"><b>{a.name}</b><span>{a.done}/{a.total}{a.ng ? <em className="red"> · {a.ng} NG</em> : ''}</span></div><Bar pct={(a.done / a.total) * 100} color={a.done === a.total ? 'var(--c1)' : 'var(--accent)'} />
          <div className="hl"><button className="mini" onClick={() => { setArea(a.id); }}>Check this area</button>{boss && a.done < a.total && <button className="mini" onClick={() => bulk(a.id)}>Mark rest OK</button>}</div></div>))}
        {d.ng.length > 0 && <><h4>NG found this shift</h4><table><tbody>{d.ng.map((n: any, i: number) => (<tr key={i}><td>{n.asset_id}</td><td>{n.area_id}</td><td>{n.ng_code}</td><td className="muted">{n.note || n.severity}</td><td>{fmt.hm(n.at)}</td></tr>))}</tbody></table></>}
      </section>
      <section>{sel ? (<>
        <h3>Checking {sel.id} <small className="muted">{sel.subtype} · {sel.area_id}</small></h3>
        <div className="seg"><button className={mode === 'ok' ? 'on' : ''} onClick={() => setMode('ok')}>OK</button><button className={mode === 'ng' ? 'on ngb' : ''} onClick={() => setMode('ng')}>NG · defect</button></div>
        <h4>Checklist</h4>{d.checklist.map(([k, label]: any) => <label key={k} className="chk"><input type="checkbox" checked={!!items[k]} onChange={(e) => { setItems({ ...items, [k]: e.target.checked }); if (!e.target.checked) setMode('ng'); }} />{label}</label>)}
        {mode === 'ng' && <><label>Defect type</label><select value={ng.ng_code} onChange={(e) => setNg({ ...ng, ng_code: e.target.value })}><option value="">Choose…</option>{codes.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}</select>
          <label>Severity</label><div className="seg">{['minor', 'major', 'critical'].map((s) => <button key={s} className={ng.severity === s ? 'on' : ''} onClick={() => setNg({ ...ng, severity: s })}>{s}</button>)}</div>
          <label>Note</label><input value={ng.note} onChange={(e) => setNg({ ...ng, note: e.target.value })} placeholder="What did you see?" /></>}
        <div className="row"><button onClick={() => setSel(null)}>Cancel</button>{mode === 'ok' ? <button className="pri" onClick={() => submit('OK')}>Mark OK</button> : <button className="pri" disabled={!ng.ng_code} onClick={() => submit('NG')}>Report NG</button>}</div>
      </>) : (<>
        <h3>Next to check {area && <button className="mini" onClick={() => setArea('')}>{area} ✕</button>}</h3>
        <input value={q} onChange={(e) => setQ(e.target.value.toUpperCase())} placeholder="Scan or type an ID…" onKeyDown={(e) => { if (e.key === 'Enter' && pend[0]) pick(pend[0]); }} />
        <table><tbody>{pend.map((a) => (<tr key={a.id} className="click" onClick={() => pick(a)}><td>{a.id}</td><td>{a.subtype}</td><td>{a.area_id}</td><td className="muted">{fmt.st(a.status)}</td></tr>))}</tbody></table>
        {!pend.length && <p className="muted">Nothing left to check here.</p>}
      </>)}</section>
    </div>{toast}
  </>);
}
