import { useRef, useState } from 'react';
import { useLive } from './live';
import { download, fmt } from './api';
import { Header, useToast } from './ui';

const DS: Record<string, [string, string]> = { areas: ['Areas / locations', 'Load these first: id, name, kind, min_stock'], products: ['Products', 'part_no, name, category, unit, customer, units_per_container'], assets: ['Trolleys and bins', 'type, subtype, area, capacity, tag, … (see template)'] };
export default function Import({ cfg }: { cfg: any }) {
  const [ds, setDs] = useState('assets'), [file, setFile] = useState<File | null>(null), [cols, setCols] = useState<any>(null), [map, setMap] = useState<Record<string, string>>({}), [res, setRes] = useState<any>(null), [busy, setBusy] = useState(false), ref = useRef<HTMLInputElement>(null);
  const { data: hist } = useLive<any[]>('/api/uploads', ['assets']); const { toast, say } = useToast();
  const reset = () => { setFile(null); setCols(null); setMap({}); setRes(null); if (ref.current) ref.current.value = ''; };
  const post = async (path: string, extra: Record<string, string> = {}) => {
    const fd = new FormData(); for (const [k, v] of Object.entries(extra)) fd.append(k, v); fd.append('file', file!);
    try { const r = await fetch(path, { method: 'POST', body: fd }); const d = await r.json(); if (!r.ok) { say(d.error || 'Upload failed', true); return null; } return d; } catch { say('Upload failed. Check the connection.', true); return null; }
  };
  const pick = async (f?: File) => { if (!f) return; reset(); setBusy(true); setFile(f); const fd = new FormData(); fd.append('file', f);
    try { const r = await fetch(`/api/upload/${ds}/columns`, { method: 'POST', body: fd }); const d = await r.json(); if (!r.ok) { say(d.error, true); setFile(null); } else { setCols(d); setMap(d.suggested); } } catch { say('Could not read the file', true); }
    setBusy(false); };
  const run = async (mode: 'preview' | 'apply') => { setBusy(true); const d = await post('/api/upload/' + ds, { mode, mapping: JSON.stringify(map) }); setBusy(false); if (d) { setRes(d); if (mode === 'apply') { say(`Imported: ${d.created} new, ${d.updated} updated, ${d.failed} failed`, d.failed > 0 && !d.created && !d.updated); } } };
  const must = ds === 'assets' ? ['type', 'subtype', 'capacity'] : ds === 'products' ? ['part_no', 'name'] : ['id', 'name'];
  const missing = cols ? must.filter((m) => !map[m]) : [];
  const key = cfg?.demo ? 'demo-reader-key' : 'YOUR_API_KEY';
  return (<>
    <Header eyebrow="Admin" title="Data import" sub="Load your own trolleys, products and areas from Excel or CSV. Valid rows are saved straight away; rows with problems are listed so you can fix and re-upload. Existing IDs are updated, never duplicated." />
    <div className="two">
      <section><h3>Upload a file</h3>
        <div className="seg">{Object.keys(DS).map((k) => <button key={k} className={ds === k ? 'on' : ''} onClick={() => { setDs(k); reset(); }}>{DS[k][0]}</button>)}</div><p className="muted">{DS[ds][1]}</p>
        <div className="row"><button onClick={() => download('/api/templates/' + ds, `template-${ds}.csv`)}>Download template</button></div>
        {!cols && <div className={'drop' + (busy ? ' busy' : '')} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }} onClick={() => ref.current?.click()}>
          {busy ? 'Reading the file…' : 'Drop a .xlsx or .csv file here, or click to choose'}<input ref={ref} type="file" hidden accept=".csv,.xlsx,.xls" onChange={(e) => pick(e.target.files?.[0])} /></div>}
        {cols && !(res && !res.preview) && (<><h4>1 · Match the columns ({file?.name}, {cols.total} rows)</h4>
          <table><thead><tr><th>Field</th><th>Column in your file</th><th>First row</th></tr></thead><tbody>{cols.fields.map((f: string) => <tr key={f}><td>{f}{must.includes(f) ? ' *' : ''}</td>
            <td><select value={map[f] || ''} onChange={(e) => setMap({ ...map, [f]: e.target.value })}><option value="">Not in my file</option>{cols.columns.map((c: string) => <option key={c}>{c}</option>)}</select></td><td className="muted">{map[f] ? String(cols.sample[0]?.[map[f]] ?? '') : ''}</td></tr>)}</tbody></table>
          {missing.length > 0 && <p className="red">Match the required fields too: {missing.join(', ')}</p>}
          <div className="row"><button onClick={reset}>Choose another file</button><button className="pri" disabled={busy || missing.length > 0} onClick={() => run('preview')}>Preview changes</button></div></>)}
        {res && (<><h4>{res.preview ? '2 · Review. Nothing is saved yet' : 'Result'}</h4>
          <div className="kp"><div>Rows<b>{res.total}</b></div><div>New<b className="ok">{res.created}</b></div><div>Updated<b>{res.updated}</b></div><div>Problems<b className="red">{res.failed}</b></div></div>
          {res.errors.length > 0 && <table><thead><tr><th>Row</th><th>Problem</th></tr></thead><tbody>{res.errors.map((e: any, i: number) => <tr key={i}><td>{e.row}</td><td className="red">{e.error}</td></tr>)}</tbody></table>}
          {res.preview ? <div className="row"><button onClick={() => setRes(null)}>Back to columns</button><button className="pri" disabled={busy || res.created + res.updated === 0} onClick={() => run('apply')}>Apply {res.created + res.updated} valid rows{res.failed ? ` (skip ${res.failed})` : ''}</button></div> : <div className="row"><button className="pri" onClick={reset}>Import another file</button></div>}</>)}
        <h4>Recent imports</h4><table><tbody>{hist?.map((h) => <tr key={h.id}><td>{fmt.dt(h.at)}</td><td>{h.dataset}</td><td>{h.filename}</td><td>{h.rows_ok}/{h.rows_total}</td><td>{h.by_user}</td></tr>)}</tbody></table></section>
      <section><h3>Reader and scanner API</h3>
        <p className="muted">RFID gates and handheld scanners post their reads here. Each read is de-duplicated by <code>event_id</code>, so re-sending after a network drop is safe. Up to 500 reads per request.</p>
        <pre>{`POST ${location.origin}/api/ingest/scan
x-api-key: ${key}
content-type: application/json

{ "events": [
  { "event_id": "gate1-0001", "reader_id": "GATE-1",
    "tag": "E200-3412-0003", "area": "ASSEMBLY",
    "ts": "${new Date().toISOString()}" }
] }`}</pre>
        <p className="muted">Reply: <code>{`{ accepted, duplicates, moved, unknown[], invalid[] }`}</code>. A read in a new area moves the asset there. Set <code>INGEST_API_KEY</code> on the server{cfg?.demo ? ' (this demo uses a sample key)' : ''}.</p>
      </section>
    </div>{toast}
  </>);
}
