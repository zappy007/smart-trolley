import { useLive } from './live';
import { fmt, go } from './api';
import { Header } from './ui';

const List = ({ rows, soon }: { rows?: any[]; soon?: boolean }) => (<>
  <table><thead><tr><th>Asset</th><th>Route</th><th>Load</th><th>Sent by</th><th>{soon ? 'Due' : 'Late by'}</th><th /></tr></thead><tbody>
    {rows?.map((m) => (<tr key={m.id}><td>{m.asset_id}</td><td>{m.from_area} → {m.to_area}</td><td>{m.part_no ? `${m.part_no} ×${m.qty}` : 'empty'}</td><td>{m.departed_by}</td>
      <td className={soon ? '' : 'red'}>{soon ? fmt.hm(m.expected_at) : fmt.age(m.late_min)}</td><td><button className="mini" onClick={() => go('inbound')}>Receive</button> <button className="mini" onClick={() => go('scan/' + m.asset_id)}>Open</button></td></tr>))}</tbody></table>
  {rows && !rows.length && <p className="muted">{soon ? 'Nothing due in the next half hour.' : 'Nothing overdue.'}</p>}</>);
export default function Overdue() {
  const { data } = useLive<any>('/api/overdue', ['movements', 'assets']);
  return (<><Header eyebrow="Monitor" title="Overdue trolleys / bins" sub="Follow up on arrivals and returns approaching or past their expected time." />
    <div className="two"><section><h3>Overdue now <span className={'pill' + (data?.overdue.length ? ' st-overdue' : '')}>{data?.overdue.length ?? 0}</span></h3><List rows={data?.overdue} /></section>
    <section><h3>Due in the next 30 minutes <span className="pill">{data?.soon.length ?? 0}</span></h3><List rows={data?.soon} soon /></section></div></>);
}
