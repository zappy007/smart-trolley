import { useRef, useState } from 'react';
import { useLive } from './live';
import { download, fmt } from './api';
import { Header, useToast } from './ui';

const DS: Record<string, [string, string]> = { areas: ['Areas / locations', 'Load these first: id, name, kind, min_stock'], products: ['Products', 'part_no, name, category, units_per_container'], assets: ['Trolleys and bins', 'type, subtype, area, capacity, tag, … (see template)'] };
export default function Import({ cfg }: { cfg: any }) {
  const [ds, setDs] = useState('assets'), [res, setRes] = useState<any>(null), [busy, setBusy] = useState(false), ref = useRef<HTMLInputElement>(null);
  const { data: hist } = useLive<any[]>('/api/uploads', ['assets']); const { toast, say } = useToast();
  const send = async (file?: File) => {
    if (!file) return; setBusy(true); setRes(null); const fd = new FormData(); fd.append('file', file);
    try { const r = await fetch('/api/upload/' + ds, { method: 'POST', body: fd }); const d = await r.json(); r.ok ? setRes(d) : say(d.error, true); } catch { say('Upload failed. Check the connection.', true); }
    setBusy(false); if (ref.current) ref.current.value = '';
  };
  const key = cfg?.demo ? 'demo-reader-key' : 'YOUR_API_KEY';
  return (<>
    <Header eyebrow="Admin" title="Data import" sub="Load your own trolleys, products and areas from Excel or CSV. Valid rows are saved straight away; rows with problems are listed so you can fix and re-upload. Existing IDs are updated, never duplicated." />
    <div className="two">
      <section><h3>Upload a file</h3>
        <div className="seg">{Object.keys(DS).map((k) => <button key={k} className={ds === k ? 'on' : ''} onClick={() => { setDs(k); setRes(null); }}>{DS[k][0]}</button>)}</div><p className="muted">{DS[ds][1]}</p>
        <div className="row"><button onClick={() => download('/api/templates/' + ds, `template-${ds}.csv`)}>Download template</button></div>
        <div className={'drop' + (busy ? ' busy' : '')} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); send(e.dataTransfer.files[0]); }} onClick={() => ref.current?.click()}>
          {busy ? 'Importing…' : 'Drop a .xlsx or .csv file here, or click to choose'}<input ref={ref} type="file" hidden accept=".csv,.xlsx,.xls" onChange={(e) => send(e.target.files?.[0])} /></div>
        {res && <><div className="kp"><div>Rows<b>{res.total}</b></div><div>Created<b className="ok">{res.created}</b></div><div>Updated<b>{res.updated}</b></div><div>Failed<b className="red">{res.failed}</b></div></div>
          {res.errors.length > 0 && <table><thead><tr><th>Row</th><th>Problem</th></tr></thead><tbody>{res.errors.map((e: any, i: number) => <tr key={i}><td>{e.row}</td><td className="red">{e.error}</td></tr>)}</tbody></table>}</>}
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
