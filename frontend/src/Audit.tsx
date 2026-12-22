import { useLive } from './live';
import { fmt } from './api';
import { Header } from './ui';

export default function Audit() {
  const { data } = useLive<any[]>('/api/audit?limit=200', ['assets', 'tickets', 'movements', 'health', 'settings']);
  return (<><Header eyebrow="Admin" title="Audit log" sub="Every change made in the system: who, what and when. Read-only." actions={<button className="pri" onClick={() => window.print()}>Print / save as PDF</button>} />
    <section><table><thead><tr><th>Time</th><th>User</th><th>Action</th><th>Asset</th><th>Result</th></tr></thead><tbody>
      {data?.map((e) => <tr key={e.id}><td>{fmt.dt(e.at)}</td><td>{e.by_user || '—'}</td><td><code>{e.payload.m} {e.payload.p}</code></td><td>{e.asset_id || ''}</td><td className={e.payload.s >= 400 ? 'red' : ''}>{e.payload.s}</td></tr>)}</tbody></table>
      {data && !data.length && <p className="muted">No changes recorded yet.</p>}</section></>);
}
