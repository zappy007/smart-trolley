import { useState } from 'react';
import { useLive } from './live';
import { fmt, jpost } from './api';
import { Header, Pill, useToast } from './ui';
import { ScanButton } from './Camera';

export default function Readers() {
  const { data: readers } = useLive<any[]>('/api/readers', ['readers']); const { data: areas } = useLive<any[]>('/api/areas', ['settings']); const { data: tags } = useLive<any[]>('/api/tags/recent', ['readers']);
  const { data: assets } = useLive<any>('/api/assets?limit=200&sort=id&active=1', ['assets']);
  const [r, setR] = useState<any>({ id: '', name: '', area_id: '' }), [t, setT] = useState<any>({ asset: '', tag: '' }), { toast, say } = useToast();
  const addReader = async () => { const x = await jpost('/api/readers', r); say(x.ok ? `Reader ${x.data.id} created` : x.data.error, !x.ok); if (x.ok) setR({ id: '', name: '', area_id: '' }); };
  const assign = async () => { const x = await jpost(`/api/assets/${t.asset}/tag`, { tag: t.tag }); say(x.ok ? `Tag assigned to ${t.asset}` : x.data.error, !x.ok); if (x.ok) setT({ asset: '', tag: '' }); };
  const ago = (s: string) => { if (!s) return 'never'; const m = Math.round((Date.now() - new Date(s).getTime()) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  return (<>
    <Header eyebrow="Admin" title="Readers & tags" sub="Register the RFID readers installed in the plant and attach a tag to each trolley or bin. Reads from a registered reader use its location automatically." />
    <div className="two"><section><h3>Provision reader</h3>
      <label>Reader ID</label><input value={r.id} onChange={(e) => setR({ ...r, id: e.target.value })} placeholder="GATE-1" /><label>Reader name</label><input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="Stores exit gate" />
      <label>Installed location</label><select value={r.area_id} onChange={(e) => setR({ ...r, area_id: e.target.value })}><option value="">Select location</option>{areas?.filter((a) => a.kind !== 'external').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <div className="row"><button className="pri" disabled={!r.id || !r.name || !r.area_id} onClick={addReader}>Create reader</button></div></section>
    <section><h3>Assign RFID / QR tag</h3><label>Tag value</label><div className="row"><input value={t.tag} onChange={(e) => setT({ ...t, tag: e.target.value })} placeholder="Scan or type the tag" /><ScanButton onResult={(x) => setT({ ...t, tag: x })} /></div>
      <label>Trolley / bin</label><select value={t.asset} onChange={(e) => setT({ ...t, asset: e.target.value })}><option value="">Select</option>{assets?.rows.map((a: any) => <option key={a.id} value={a.id}>{a.id} · {a.subtype} · {a.tag || 'no tag'}</option>)}</select>
      <div className="row"><button className="pri" disabled={!t.asset || !t.tag} onClick={assign}>Assign tag</button></div>
      <h4>Recent assignments</h4><table><tbody>{tags?.map((x, i) => <tr key={i}><td>{x.asset_id}</td><td>{x.tag}</td><td className="muted">{x.by_user} · {fmt.dt(x.at)}</td></tr>)}</tbody></table>{tags && !tags.length && <p className="muted">No records yet.</p>}</section></div>
    <section><h3>Registered readers</h3><table><thead><tr><th>ID</th><th>Name</th><th>Location</th><th>Last read</th><th>Status</th><th /></tr></thead><tbody>
      {readers?.map((x) => <tr key={x.id}><td>{x.id}</td><td>{x.name}</td><td>{x.area_name}</td><td>{ago(x.last_seen)}</td><td><Pill s={x.active ? 'available' : 'inactive'}>{x.active ? 'Active' : 'Disabled'}</Pill></td>
        <td><button className="mini" onClick={() => jpost('/api/readers/' + x.id, { active: !x.active }, 'PUT')}>{x.active ? 'Disable' : 'Enable'}</button></td></tr>)}</tbody></table>
      {readers && !readers.length && <p className="muted">No readers yet. Create one above, then point the device at <code>/api/ingest/scan</code> (see Data import).</p>}</section>{toast}</>);
}
