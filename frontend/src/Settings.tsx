import { useEffect, useState } from 'react';
import { useLive } from './live';
import { jpost, jget } from './api';
import { Header, useToast } from './ui';

const ROLES = ['admin', 'supervisor', 'operator', 'repair', 'qc', 'viewer'];
export default function Settings({ cfg }: { cfg: any }) {
  const [tab, setTab] = useState('general'); const { toast, say } = useToast();
  const { data: s } = useLive<any>('/api/settings', ['settings']); const { data: routes } = useLive<any[]>('/api/routes', ['settings']); const { data: users } = useLive<any[]>('/api/users');
  const { data: areas } = useLive<any[]>('/api/areas'); const { data: codes } = useLive<any[]>('/api/rejection-codes');
  const [f, setF] = useState<any>(null); const [nu, setNu] = useState<any>({ role: 'operator' }); const [nc, setNc] = useState<any>({ severity: 'minor' });
  useEffect(() => { if (s && !f) setF(JSON.parse(JSON.stringify(s))); }, [s]);
  const save = async (keys: string[]) => { const r = await jpost('/api/settings', Object.fromEntries(keys.map((k) => [k, f[k]])), 'PUT'); say(r.ok ? 'Settings saved. Applied immediately.' : r.data.error, !r.ok); };
  const num = (k: string, label: string, unit = '') => <div key={k}><label>{label}</label><div className="row"><input type="number" value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} />{unit && <span className="muted">{unit}</span>}</div></div>;
  const tabs = [['general', 'Thresholds'], ['rules', 'Enforcement'], ['compat', 'Compatibility'], ['routes', 'Routes'], ['users', 'Users'], ['codes', 'Rejection codes']];
  return (<>
    <Header eyebrow="Admin" title="Settings" sub="Rules the system applies on every scan. Changes take effect immediately and are recorded in the audit log." />
    <div className="tabs">{tabs.map(([k, l]) => <a key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</a>)}</div>
    {!f ? <p>Loading…</p> : tab === 'general' ? (<section><div className="two">
      <div><label>Plant name</label><input value={f.plant_name || ''} onChange={(e) => setF({ ...f, plant_name: e.target.value })} />
        {num('qty_tolerance_pct', 'Quantity tolerance · pass', '% difference')}{num('qty_reject_pct', 'Quantity deviation · reject above', '% difference')}{num('capacity_warn_pct', 'Capacity warning', '% of capacity')}{num('no_move_hours', 'No-movement alert after', 'hours')}{num('in_transit_limit', 'In-transit overdue after', 'minutes')}
        <label>Health check target time</label><input value={f.health_target || ''} onChange={(e) => setF({ ...f, health_target: e.target.value })} placeholder="07:30" /></div>
      <div><h4>Repair SLA (hours)</h4>{['critical', 'high', 'medium', 'low'].map((p) => <div key={p} className="row"><label style={{ width: 90 }}>{p}</label><input type="number" value={f.sla_hours?.[p] ?? ''} onChange={(e) => setF({ ...f, sla_hours: { ...f.sla_hours, [p]: Number(e.target.value) } })} /></div>)}
        <h4>Kanban column limits (0 = none)</h4>{['available', 'kitting', 'transit', 'in_use', 'return', 'repair', 'acceptance', 'hold'].map((k) => <div key={k} className="row"><label style={{ width: 90 }}>{k}</label><input type="number" value={f.kanban_limits?.[k] ?? 0} onChange={(e) => setF({ ...f, kanban_limits: { ...f.kanban_limits, [k]: Number(e.target.value) } })} /></div>)}</div>
      </div><div className="row"><button className="pri" onClick={() => save(['plant_name', 'qty_tolerance_pct', 'qty_reject_pct', 'capacity_warn_pct', 'no_move_hours', 'in_transit_limit', 'health_target', 'sla_hours', 'kanban_limits'])}>Save</button></div>
      <h4>Hand-over</h4><p className="muted">Deletes every trolley, bin, product, movement, ticket and health check so all numbers start at 0. Users, settings, areas, routes and the audit log stay.</p>
      <button onClick={async () => { if (prompt('This deletes all operational data. Type CLEAR to confirm.') !== 'CLEAR') return; const r = await jpost('/api/admin/clear-data', { confirm: 'CLEAR' }); say(r.ok ? 'All data cleared. Numbers are at 0.' : r.data.error, !r.ok); }}>Clear all data</button>
      {cfg?.demo && <><h4>Demo</h4><button onClick={async () => { if (confirm('Reset all data back to the demo set?')) { const r = await jpost('/api/admin/reset-demo'); say(r.ok ? 'Demo data restored' : r.data.error, !r.ok); } }}>Reset demo data</button></>}</section>
    ) : tab === 'rules' ? (<section><p className="muted">Switch plant rules on or off. Capacity checks and approval for outside-plant moves always apply.</p>
      {([['enforce_routes', 'Enforce allowed product routes', 'A trolley can only go where Routes says it may.'], ['enforce_compat', 'Enforce trolley / product compatibility', 'A trolley type may only carry the part categories ticked under Compatibility.'], ['restrict_location', 'Restrict operations by assigned location', 'Operators can only act in the locations given to them under Users. Admins are not restricted.']] as any[]).map(([k, t, d]) =>
        <label key={k} className="chk sw"><input type="checkbox" checked={f[k] !== false && (k !== 'restrict_location' || f[k] === true)} onChange={(e) => setF({ ...f, [k]: e.target.checked })} /><span><b>{t}</b><small className="muted">{d}</small></span></label>)}
      <div className="row"><button className="pri" onClick={() => save(['enforce_routes', 'enforce_compat', 'restrict_location'])}>Save enforcement</button></div></section>
    ) : tab === 'compat' ? (<section><p className="muted">Which part categories may go on which trolley type. Tick = allowed.</p>
      <table><thead><tr><th>Part category</th>{['Kitting', 'WIP rack', 'FG cart', 'Bin'].map((t) => <th key={t}>{t}</th>)}</tr></thead><tbody>
        {Object.keys(f.compat || {}).map((cat) => <tr key={cat}><td>{cat}</td>{['Kitting', 'WIP rack', 'FG cart', 'Bin'].map((t) => <td key={t}><input type="checkbox" checked={(f.compat[cat] || []).includes(t)} onChange={(e) => { const cur = new Set(f.compat[cat] || []); e.target.checked ? cur.add(t) : cur.delete(t); setF({ ...f, compat: { ...f.compat, [cat]: [...cur] } }); }} /></td>)}</tr>)}</tbody></table>
      <div className="row"><button className="pri" onClick={() => save(['compat'])}>Save</button></div></section>
    ) : tab === 'routes' ? (<section><table><thead><tr><th>From</th><th>To</th><th>Allowed</th><th>Needs approval</th><th>Travel (min)</th></tr></thead><tbody>
      {routes?.map((r) => { const upd = (p: any) => jpost('/api/routes', { ...r, ...p }, 'PUT').then((x) => say(x.ok ? 'Route saved' : x.data.error, !x.ok)); return <tr key={r.from_area + r.to_area}><td>{r.from_name}</td><td>{r.to_name}</td>
        <td><input type="checkbox" checked={r.allowed} onChange={(e) => upd({ allowed: e.target.checked })} /></td><td><input type="checkbox" checked={r.needs_approval} onChange={(e) => upd({ needs_approval: e.target.checked })} /></td><td><input type="number" style={{ width: 80 }} defaultValue={r.travel_min} onBlur={(e) => upd({ travel_min: e.target.value })} /></td></tr>; })}</tbody></table></section>
    ) : tab === 'users' ? (<section><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Active</th><th>Locations</th><th>New password</th></tr></thead><tbody>
      {users?.map((u) => <tr key={u.id}><td>{u.name}</td><td>{u.username}</td><td><select value={u.role} onChange={(e) => jpost('/api/users/' + u.id, { role: e.target.value }, 'PUT').then((x) => say(x.ok ? 'Saved' : x.data.error, !x.ok))}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></td>
        <td><input type="checkbox" checked={u.active} onChange={(e) => jpost('/api/users/' + u.id, { active: e.target.checked }, 'PUT').then((x) => say(x.ok ? 'Saved' : x.data.error, !x.ok))} /></td>
        <td><select multiple size={3} value={u.areas || []} onChange={(e) => jpost('/api/users/' + u.id, { areas: [...e.target.selectedOptions].map((o) => o.value) }, 'PUT').then((x) => say(x.ok ? 'Locations saved' : x.data.error, !x.ok))}>{areas?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></td>
        <td><input type="password" style={{ width: 120 }} placeholder="••••" onBlur={(e) => { if (e.target.value) { jpost('/api/users/' + u.id, { pin: e.target.value }, 'PUT').then((x) => say(x.ok ? 'PIN changed' : x.data.error, !x.ok)); e.target.value = ''; } }} /></td></tr>)}</tbody></table>
      <h4>Add user</h4><div className="row wrap"><input placeholder="Full name" onChange={(e) => setNu({ ...nu, name: e.target.value })} /><input placeholder="Username" onChange={(e) => setNu({ ...nu, username: e.target.value })} /><input placeholder={`Password (${cfg?.minPassword || 4}+ characters)`} type="password" onChange={(e) => setNu({ ...nu, pin: e.target.value })} />
        <select value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
        <button className="pri" onClick={async () => { const r = await jpost('/api/users', nu); say(r.ok ? 'User added' : r.data.error, !r.ok); }}>Add</button></div>
      <p className="muted">Leave Locations empty for no restriction (used with the “Restrict operations by assigned location” switch). Roles: admin everything · supervisor approvals and sign-off · operator moves and checks · repair tickets · qc releases holds · viewer read-only.</p></section>
    ) : (<section><table><thead><tr><th>Code</th><th>Meaning</th><th>Severity</th></tr></thead><tbody>{codes?.map((c) => <tr key={c.code}><td>{c.code}</td><td>{c.label}</td><td>{c.severity}</td></tr>)}</tbody></table>
      <h4>Add or edit a code</h4><div className="row wrap"><input placeholder="RJ-Q03" onChange={(e) => setNc({ ...nc, code: e.target.value.toUpperCase() })} /><input placeholder="Meaning" onChange={(e) => setNc({ ...nc, label: e.target.value })} /><select onChange={(e) => setNc({ ...nc, severity: e.target.value })}><option>minor</option><option>major</option><option>critical</option></select>
        <button className="pri" onClick={async () => { const r = await jpost('/api/rejection-codes', nc); say(r.ok ? 'Saved' : r.data.error, !r.ok); }}>Save code</button></div></section>)}
    {toast}</>);
}
