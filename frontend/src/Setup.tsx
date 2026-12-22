import { useState } from 'react';
import { useLive } from './live';
import { go, jpost } from './api';
import { Header, useToast } from './ui';

const ZONES = ['Stores', 'Kitting', 'Production', 'Assembly', 'Quality', 'Finished goods', 'Maintenance', 'Dispatch', 'Other'];
const CATS = ['Raw material', 'Sub-assembly', 'Finished goods', 'Unspecified'];
export default function Setup() {
  const { data: areas } = useLive<any[]>('/api/areas', ['settings', 'assets']); const { data: parts } = useLive<any[]>('/api/products', ['assets']); const { toast, say } = useToast();
  const [l, setL] = useState<any>({ id: '', name: '', zone: 'Other', external: false, min_stock: 0 }), [p, setP] = useState<any>({ part_no: '', name: '', category: 'Unspecified', unit: 'pcs', customer: '', units_per_container: 12 }), [editL, setEL] = useState(false), [editP, setEP] = useState(false);
  const saveL = async () => { const r = editL ? await jpost('/api/areas/' + l.id, l, 'PUT') : await jpost('/api/areas', l); say(r.ok ? `Location ${editL ? 'saved' : 'added'}` : r.data.error, !r.ok); if (r.ok) { setL({ id: '', name: '', zone: 'Other', external: false, min_stock: 0 }); setEL(false); } };
  const saveP = async () => { const r = editP ? await jpost('/api/products/' + encodeURIComponent(p.part_no), p, 'PUT') : await jpost('/api/products', p); say(r.ok ? `Product ${editP ? 'saved' : 'added'}` : r.data.error, !r.ok); if (r.ok) { setP({ part_no: '', name: '', category: 'Unspecified', unit: 'pcs', customer: '', units_per_container: 12 }); setEP(false); } };
  return (<>
    <Header eyebrow="Admin" title="Plant setup" sub="Create the real plant records: locations and products. IDs must be unique. Trolleys and bins are added under Add trolley / bin." actions={<><button onClick={() => go('import')}>Bulk import</button><button onClick={() => go('add')}>Add trolley / bin</button></>} />
    <div className="two"><section><h3>{editL ? 'Edit location' : 'Location'}</h3>
      <label>Location ID</label><input disabled={editL} value={l.id} onChange={(e) => setL({ ...l, id: e.target.value.toUpperCase() })} placeholder="PACKING" /><label>Name</label><input value={l.name} onChange={(e) => setL({ ...l, name: e.target.value })} />
      <label>Plant area</label><select value={l.zone} onChange={(e) => setL({ ...l, zone: e.target.value })}>{ZONES.map((z) => <option key={z}>{z}</option>)}</select>
      <label>Minimum stock of empty trolleys / bins</label><input type="number" value={l.min_stock} onChange={(e) => setL({ ...l, min_stock: e.target.value })} />
      {!editL && <label className="chk"><input type="checkbox" checked={l.external} onChange={(e) => setL({ ...l, external: e.target.checked })} />Outside plant (needs approval to send there)</label>}
      <div className="row"><button className="pri" disabled={!l.id || !l.name} onClick={saveL}>{editL ? 'Save location' : 'Add location'}</button>{editL && <button onClick={() => { setEL(false); setL({ id: '', name: '', zone: 'Other', external: false, min_stock: 0 }); }}>Cancel</button>}</div>
      <h4>Locations</h4><table><thead><tr><th>ID</th><th>Name</th><th>Area</th><th>Min</th></tr></thead><tbody>{areas?.map((a) => <tr key={a.id} className="click" onClick={() => { setEL(true); setL({ ...a }); }}><td>{a.id}</td><td>{a.name}{a.kind === 'external' ? ' · outside' : ''}</td><td>{a.zone}</td><td>{a.min_stock}</td></tr>)}</tbody></table><small className="muted">Click a row to edit it.</small></section>
    <section><h3>{editP ? 'Edit product / part' : 'Product / part'}</h3>
      <label>Product code</label><input disabled={editP} value={p.part_no} onChange={(e) => setP({ ...p, part_no: e.target.value })} /><label>Product name</label><input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
      <div className="row"><div><label>Category</label><select value={p.category} onChange={(e) => setP({ ...p, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></div><div><label>Quantity unit</label><input value={p.unit} onChange={(e) => setP({ ...p, unit: e.target.value })} /></div></div>
      <div className="row"><div><label>Customer</label><input value={p.customer || ''} onChange={(e) => setP({ ...p, customer: e.target.value })} /></div><div><label>Units per container</label><input type="number" value={p.units_per_container} onChange={(e) => setP({ ...p, units_per_container: e.target.value })} /></div></div>
      <div className="row"><button className="pri" disabled={!p.part_no || !p.name} onClick={saveP}>{editP ? 'Save product' : 'Add product'}</button>{editP && <button onClick={() => { setEP(false); setP({ part_no: '', name: '', category: 'Unspecified', unit: 'pcs', customer: '', units_per_container: 12 }); }}>Cancel</button>}</div>
      <h4>Products</h4><table><thead><tr><th>Code</th><th>Name</th><th>Category</th><th>Customer</th></tr></thead><tbody>{parts?.map((x) => <tr key={x.part_no} className="click" onClick={() => { setEP(true); setP({ ...x, customer: x.customer || '' }); }}><td>{x.part_no}</td><td>{x.name}</td><td>{x.category}</td><td>{x.customer || '—'}</td></tr>)}</tbody></table>
      {parts && !parts.length && <p className="muted">No products yet.</p>}</section></div>{toast}</>);
}
