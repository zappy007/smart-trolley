import { useLive } from './live';
import { go } from './api';
import { Bar, Header } from './ui';

const Tile = ({ label, n, sub, warn, c }: { label: string; n: number | string; sub: string; warn?: boolean; c?: string }) => (
  <div className={'tile' + (warn ? ' warn' : '')}><span>{label}</span><b style={c ? { color: c } : undefined}>{n}</b><small>{sub}</small></div>
);

export default function Overview() {
  const { data: d, live } = useLive<any>('/api/overview', ['assets', 'movements']);
  if (!d) return <p>Loading…</p>;
  const t = d.tiles, m = d.movement, max = Math.max(1, ...m.hourly.map((h: any) => h.requested));
  const mix = [['Available', t.available, 'var(--c1)'], ['In use', t.in_use, 'var(--c2)'], ['In transit', t.in_transit, 'var(--c3)'], ['Maintenance', t.maintenance, 'var(--c4)']];
  const total = mix.reduce((a, b) => a + (b[1] as number), 0);
  let acc = 0; const grad = mix.map(([, v, c]) => { const s = acc; acc += ((v as number) / total) * 100; return `${c} ${s}% ${acc}%`; }).join(',');
  return (<>
    <header><div><span className="eyebrow">01 — Monitor</span><h2>Plant overview</h2><p>Live trolley and bin status, movement performance and operational alerts.</p></div></header>
    <div className="tiles">
      <Tile label="Total trolleys / bins" n={d.totals.total} sub={`${d.totals.active} active · ${d.totals.inactive} inactive`} />
      <Tile c="var(--c1)" label="Available" n={t.available} sub="Empty, ready to allocate" />
      <Tile c="var(--c2)" label="In use" n={t.in_use} sub="Loaded at a plant location" />
      <Tile c="var(--c3)" label="In transit" n={t.in_transit} sub="Awaiting physical receipt" />
      <Tile label="Overdue" n={t.overdue} sub="Past expected time" warn={t.overdue > 0} />
      <Tile c="var(--c4)" label="Maintenance" n={t.maintenance} sub="Repair / PM" />
      <Tile label="No movement 48 h" n={t.no_movement_48h} sub="Check in Trolley fleet" />
    </div>
    <div className="ops">
      <div className="opc" onClick={() => go('kanban')}><span>QC hold</span><b>{d.ops.hold}</b><small>loads waiting for a decision</small></div>
      <div className="opc" onClick={() => go('ng')}><span>Awaiting acceptance</span><b>{d.ops.acceptance}</b><small>repaired, to be accepted</small></div>
      <div className="opc" onClick={() => go('ng')}><span>Open repairs</span><b>{d.ops.open_ng}</b><small className={d.ops.breached ? 'red' : ''}>{d.ops.breached} past SLA</small></div>
      <div className="opc" onClick={() => go('maint')}><span>PM overdue</span><b className={d.ops.pm_overdue ? 'red' : ''}>{d.ops.pm_overdue}</b><small>preventive maintenance</small></div>
      <div className="opc" onClick={() => go('health')}><span>Health check · shift {d.ops.shift}</span><b>{d.ops.health.total ? Math.round((d.ops.health.done / d.ops.health.total) * 100) : 0}%</b><Bar pct={d.ops.health.total ? (d.ops.health.done / d.ops.health.total) * 100 : 0} /><small>{d.ops.health.done} of {d.ops.health.total} · target {d.ops.target}</small></div>
    </div>
    <div className="grid">
      <section><h3>Trolley availability</h3>
        <div className="donut" style={{ background: `conic-gradient(${grad})` }}><i><b>{d.totals.active}</b>active</i></div>
        {mix.map(([l, v, c]) => <div key={l as string} className="leg"><u style={{ background: c as string }} />{l} {v}</div>)}
        <h4>Available vs minimum by area</h4>
        {d.availability.map((a: any) => (<div key={a.id} className="bar"><span>{a.name}</span>
          <div><i style={{ width: Math.min(100, (a.available / a.minimum) * 100) + '%', background: a.available < a.minimum ? 'var(--danger)' : 'var(--accent)' }} /></div><em>{a.available}/{a.minimum}</em></div>))}
      </section>
      <section><h3>Movement performance · today</h3>
        <div className="kp"><div>Requested<b>{m.requested}</b></div><div>Received<b>{m.received}</b></div><div>Rejected<b className="red">{m.rejected}</b></div><div>Req→receipt<b>{m.req_to_receipt} h</b></div></div>
        <div className="chart">{m.hourly.map((h: any) => (<div key={h.h}><i style={{ height: (h.requested / max) * 100 + '%' }} /><i className="b2" style={{ height: (h.received / max) * 100 + '%' }} /><small>{h.h}</small></div>))}</div>
      </section>
      <section><h3>Action centre <span className="pill">{d.actions.length} open</span></h3>
        {d.actions.map((a: any, i: number) => (<div key={i} className="act"><span className={'tag ' + a.tag.replace(' ', '')}>{a.tag}</span><div><b>{a.title}</b><small>{a.text}</small></div><button onClick={() => go(a.go || 'scan')}>{a.button}</button></div>))}
        {!d.actions.length && <p>All clear.</p>}
      </section>
    </div>
  </>);
}
