import { useState } from 'react';
import { useLive } from './live';
import { fmt, go, jpost } from './api';
import { Header, useToast } from './ui';

const DROP: Record<string, string[]> = { available: ['kitting'], kitting: ['available'], in_use: ['return', 'available'], return: ['available'] };   // card status -> allowed target columns
const COLOR: Record<string, string> = { available: 'var(--c1)', kitting: 'var(--c2)', transit: 'var(--c3)', in_use: 'var(--c2)', return: 'var(--muted)', repair: 'var(--c4)', acceptance: 'var(--warn)', hold: 'var(--danger)' };

export default function Kanban() {
  const [area, setArea] = useState(''), [type, setType] = useState(''), [q, setQ] = useState(''), [drag, setDrag] = useState<any>(null), [over, setOver] = useState('');
  const qs = new URLSearchParams({ ...(area && { area }), ...(type && { type }), ...(q && { q }) }).toString();
  const { data } = useLive<any>('/api/kanban' + (qs ? '?' + qs : ''), ['assets', 'tickets']);
  const { data: areas } = useLive<any[]>('/api/areas');
  const { toast, say } = useToast();
  const colOf = (st: string) => ({ available: 'available', kitting: 'kitting', in_transit: 'transit', in_use: 'in_use', returning: 'return', ng: 'repair', maintenance: 'repair', acceptance: 'acceptance', hold: 'hold' } as any)[st];
  const ok = (col: string) => drag && (DROP[colOf(drag.status)] || []).includes(col);
  const drop = async (col: string) => {
    const c = drag; setDrag(null); setOver(''); if (!c || colOf(c.status) === col) return;
    if (!(DROP[colOf(c.status)] || []).includes(col)) return say(`${c.id} cannot move from “${colOf(c.status)}” to “${col}” by hand. Use Outbound, Inbound or the repair flow.`, true);
    const r = await jpost(`/api/assets/${c.id}/move-status`, { to: col }); say(r.ok ? `${c.id} moved` : r.data.error, !r.ok);
  };
  const qc = async (id: string, action: string) => { const r = await jpost(`/api/assets/${id}/release`, { action }); say(r.ok ? 'QC decision saved' : r.data.error, !r.ok); };
  return (<>
    <Header eyebrow="02 — Monitor" title="Kanban board" sub="Every trolley and bin as a card. Drag a card to the next step where it is allowed. Oldest cards are first." />
    <div className="filters">
      <input placeholder="Search ID…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 200 }} />
      <select value={area} onChange={(e) => setArea(e.target.value)}><option value="">All areas</option>{areas?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <select value={type} onChange={(e) => setType(e.target.value)}><option value="">Trolleys and bins</option><option value="trolley">Trolleys</option><option value="bin">Bins</option></select>
    </div>
    <div className="kanban">
      {data?.columns.map((c: any) => {
        const full = c.limit && c.count > c.limit;
        return (<div key={c.key} className={'kcol' + (over === c.key ? (ok(c.key) ? ' dropok' : ' dropbad') : '')} onDragOver={(e) => { e.preventDefault(); setOver(c.key); }} onDragLeave={() => setOver('')} onDrop={() => drop(c.key)}>
          <div className="khead"><i style={{ background: COLOR[c.key] }} /><b>{c.title}</b><span className={'kcount' + (full ? ' red' : '')}>{c.count}{c.limit ? ` / ${c.limit}` : ''}</span></div>
          <div className="kcards">
            {c.cards.map((k: any) => (<div key={k.id} className={'kcard' + (k.late ? ' late' : '')} draggable onDragStart={() => setDrag(k)} onDragEnd={() => { setDrag(null); setOver(''); }} onClick={() => go('scan/' + k.id)}>
              <div className="kid">{k.id}{k.late > 0 && <em className="tag">+{k.late} MIN</em>}{k.pm_due && <em className="tag LOWSTOCK">PM</em>}</div>
              <small>{k.subtype} · {k.area_id}{k.part_no ? ` · ${k.part_no} ×${k.load_qty}` : ''}</small><small className="muted">{fmt.age(k.mins)} in this step</small>
              {c.key === 'hold' && <div className="row" onClick={(e) => e.stopPropagation()}><button className="mini" onClick={() => qc(k.id, 'accept')}>Accept</button><button className="mini" onClick={() => qc(k.id, 'reject')}>Reject</button></div>}
            </div>))}
            {c.count > c.cards.length && <small className="muted">+{c.count - c.cards.length} more. Use search or filters.</small>}
            {!c.count && <small className="muted">Empty</small>}
          </div></div>);
      })}
    </div>{toast}
  </>);
}
