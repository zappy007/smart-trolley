import { useState } from 'react';
import { useLive } from './live';
import { download, fmt, go } from './api';
import { Header, Pill } from './ui';

const STATUSES = ['available', 'kitting', 'in_transit', 'in_use', 'returning', 'ng', 'maintenance', 'acceptance', 'hold', 'inactive'];
export default function Fleet({ canAdd }: { canAdd: boolean }) {
  const [f, setF] = useState<any>({ q: '', status: '', area: '', type: '', active: '1', sort: 'id', dir: 'asc', page: 1 });
  const qs = new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' ) as any)).toString();
  const { data } = useLive<any>('/api/assets?limit=25&' + qs, ['assets']); const { data: areas } = useLive<any[]>('/api/areas');
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v, page: k === 'page' ? v : 1 }));
  const sort = (c: string) => setF((p: any) => ({ ...p, sort: c, dir: p.sort === c && p.dir === 'asc' ? 'desc' : 'asc' }));
  const th = (c: string, t: string) => <th className="sortable" onClick={() => sort(c)}>{t}{f.sort === c ? (f.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>;
  return (<>
    <Header eyebrow="Monitor" title="Trolley fleet" sub="Every trolley and bin: where it is, what state it is in, and when it needs service."
      actions={<><button onClick={() => download('/api/export/assets?format=xlsx', 'fleet.xlsx')}>Export Excel</button>{canAdd && <button className="pri" onClick={() => go('add')}>Add trolley / bin</button>}</>} />
    <section>
      <div className="filters">
        <input placeholder="Search ID or tag…" value={f.q} onChange={(e) => set('q', e.target.value)} style={{ maxWidth: 220 }} />
        <select value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{fmt.st(s)}</option>)}</select>
        <select value={f.area} onChange={(e) => set('area', e.target.value)}><option value="">All areas</option>{areas?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select value={f.type} onChange={(e) => set('type', e.target.value)}><option value="">Trolleys and bins</option><option value="trolley">Trolleys</option><option value="bin">Bins</option></select>
        <select value={f.active} onChange={(e) => set('active', e.target.value)}><option value="1">Active</option><option value="0">Inactive / retired</option><option value="all">All</option></select>
        <span className="muted">{data ? `${data.total} assets` : ''}</span>
      </div>
      <table><thead><tr>{th('id', 'Asset')}{th('subtype', 'Type')}{th('status', 'Status')}{th('area_id', 'Area')}<th>Load</th>{th('last_move_at', 'Last move')}{th('next_pm_at', 'Next PM')}<th>Check</th></tr></thead><tbody>
        {data?.rows.map((a: any) => (<tr key={a.id} className="click" onClick={() => go('scan/' + a.id)}><td>{a.id}</td><td>{a.subtype}</td><td><Pill s={a.status}>{fmt.st(a.status)}</Pill></td><td>{a.area_id}</td>
          <td>{a.load_qty ? `${a.load_qty}/${a.capacity} ${a.part_no || ''}` : '—'}</td><td className={a.idle_h > 48 ? 'red' : ''}>{a.idle_h < 1 ? 'now' : a.idle_h < 48 ? a.idle_h + ' h ago' : Math.round(a.idle_h / 24) + ' d ago'}</td>
          <td className={a.next_pm_at && new Date(a.next_pm_at) < new Date() ? 'red' : ''}>{fmt.d(a.next_pm_at)}</td><td>{a.last_check_result || '—'}</td></tr>))}
      </tbody></table>
      {data && <div className="pager"><button disabled={f.page <= 1} onClick={() => set('page', f.page - 1)}>Previous</button><span>Page {data.page} of {data.pages}</span><button disabled={f.page >= data.pages} onClick={() => set('page', f.page + 1)}>Next</button></div>}
    </section>
  </>);
}
