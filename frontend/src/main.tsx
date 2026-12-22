import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import '@fontsource/exo-2/500.css';
import '@fontsource/exo-2/600.css';
import '@fontsource/exo-2/700.css';
import '@fontsource/montserrat/400.css';
import '@fontsource/montserrat/500.css';
import '@fontsource/montserrat/600.css';
import '@fontsource/montserrat/700.css';
import './style.css';
import Overview from './Overview';
import Scan from './Scan';
import Outbound from './Outbound';
import Inbound from './Inbound';
import Kanban from './Kanban';
import Fleet from './Fleet';
import Add from './Add';
import Health from './Health';
import Tickets from './Tickets';
import Reports from './Reports';
import Import from './Import';
import Settings from './Settings';
import Audit from './Audit';
import Login from './Login';
import Overdue from './Overdue';
import Approvals from './Approvals';
import Movements from './Movements';
import Products from './Products';
import Setup from './Setup';
import Readers from './Readers';
import { useLive } from './live';
import { getToken, setToken, jget, queueSize, flushQueue } from './api';

const I: Record<string, string> = {
  inbound: 'M21 12H7m5-5l-5 5 5 5M3 5v14', overview: 'M3 12l9-8 9 8M5 10v10h14V10', scan: 'M4 7V4h3M20 7V4h-3M4 17v3h3M20 17v3h-3M7 12h10', move: 'M3 12h14m-5-5l5 5-5 5M21 5v14',
  kanban: 'M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v13h-4z', fleet: 'M3 7h13v9H3zM16 10h3l2 3v3h-5M7 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM17 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z',
  check: 'M9 12l2 2 4-4M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', ng: 'M12 3l10 18H2zM12 10v4M12 17v.5', tool: 'M14 6a4 4 0 005 5l-9 9a2 2 0 01-3-3l9-9a4 4 0 00-2-2z', report: 'M5 3h10l4 4v14H5zM9 13h6M9 17h6M9 9h3',
  add: 'M12 5v14M5 12h14', upload: 'M12 16V4m-4 4l4-4 4 4M4 20h16', cog: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-4-2 1a7 7 0 00-2-1l-1-2H9L8 7a7 7 0 00-2 1L4 7l-2 4 2 1v2l-2 1 2 4 2-1a7 7 0 002 1l1 2h4l1-2a7 7 0 002-1l2 1 2-4-2-1z', audit: 'M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4', out: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  sun: 'M12 4V2m0 20v-2M4 12H2m20 0h-2M6 6L4.5 4.5M19.5 19.5L18 18M6 18l-1.5 1.5M19.5 4.5L18 6M12 17a5 5 0 100-10 5 5 0 000 10z', moon: 'M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z',
};
const Icon = ({ n }: { n: string }) => <svg className="ic" viewBox="0 0 24 24"><path d={I[n]} /></svg>;


type Item = [string, string, string, string[]?];   // id, label, icon, roles allowed (undefined = all)
const ADM = ['admin'], SUP = ['admin', 'supervisor'];
const groups: [string, Item[]][] = [
  ['MONITOR', [['overview', 'Overview', 'overview'], ['kanban', 'Kanban board', 'kanban'], ['fleet', 'Trolley fleet', 'fleet'], ['overdue', 'Overdue trolleys / bins', 'ng']]],
  ['OPERATE', [['scan', 'Scan trolley / bin', 'scan'], ['move', 'Outbound · Move', 'move'], ['inbound', 'Inbound · Receipt', 'inbound'], ['approvals', 'Approvals', 'check'], ['history', 'Movement history', 'report'], ['products', 'Products & materials', 'fleet'], ['health', 'Daily health check', 'check'], ['ng', 'NG feedback', 'ng'], ['maint', 'Maintenance', 'tool']]],
  ['ANALYSE', [['reports', 'Reports', 'report']]],
  ['ADMIN', [['setup', 'Plant setup', 'cog', SUP], ['add', 'Add trolley / bin', 'add', SUP], ['readers', 'Readers & tags', 'scan', SUP], ['import', 'Data import', 'upload', SUP], ['settings', 'Settings', 'cog', ADM], ['audit', 'Audit log', 'audit', ADM]]],
];
const shift = () => { const h = new Date().getHours(); return h >= 6 && h < 14 ? 'A · 06–14' : h >= 14 && h < 22 ? 'B · 14–22' : 'C · 22–06'; };
const parse = () => { const [page, ...r] = (location.hash.slice(1) || 'overview').split('/'); return { page, arg: r.join('/') }; };

function App() {
  const [cfg, setCfg] = useState<any>(null), [user, setUser] = useState<any>(null), [ready, setReady] = useState(false), [r, setR] = useState(parse()), [q, setQ] = useState(queueSize());
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || 'light'), [menu, setMenu] = useState(false);
  const { live } = useLive<any>('/api/health', ['assets']);
  useEffect(() => {
    (async () => {
      const c = await jget('/api/config').catch(() => null); setCfg(c);
      if (c && !c.authRequired) setUser({ name: 'operator', role: 'admin' });
      else if (getToken()) { const res = await fetch('/api/auth/me'); if (res.ok) setUser(await res.json()); }
      setReady(true);
    })();
    const h = () => { setR(parse()); setMenu(false); }, a = () => setUser(null), qq = () => setQ(queueSize());
    addEventListener('hashchange', h); addEventListener('st-auth', a); addEventListener('st-queue', qq);
    return () => { removeEventListener('hashchange', h); removeEventListener('st-auth', a); removeEventListener('st-queue', qq); };
  }, []);
  const flip = () => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch {} };
  if (!ready) return <div className="boot">Loading…</div>;
  if (!user) return <Login cfg={cfg} onLogin={(u) => { setUser(u); location.hash = 'overview'; }} />;
  const role = user.role, canWrite = role !== 'viewer';
  const ok = (it: Item) => !it[3] || it[3].includes(role);
  const page = r.page;
  const view = ({
    overview: <Overview />, kanban: <Kanban />, fleet: <Fleet canAdd={ok(['', '', '', SUP])} />, scan: <Scan arg={r.arg} />, move: <Outbound />, inbound: <Inbound />, health: <Health role={role} />,
    overdue: <Overdue />, approvals: <Approvals role={role} />, history: <Movements />, products: <Products />, setup: <Setup />, readers: <Readers />,
    ng: <Tickets mode="ng" role={role} />, maint: <Tickets mode="pm" role={role} />, reports: <Reports />, add: <Add />, import: <Import cfg={cfg} />, settings: <Settings cfg={cfg} />, audit: <Audit />,
  } as Record<string, any>)[page] ?? <Overview />;
  const allowedPage = groups.flatMap(([, it]) => it).find((it) => it[0] === page);
  return (<div className="app">
    <aside className={menu ? 'open' : ''}>
      <div className="brand"><svg className="ic" viewBox="0 0 24 24"><path d="M12 2l8.5 5v10L12 22l-8.5-5V7zM12 12l8.5-5M12 12v10M12 12L3.5 7" /></svg><div><h1>Smart Trolley</h1><small>PLANT OPERATIONS</small></div></div>
      {groups.map(([g, items]) => { const vis = items.filter(ok); return vis.length ? <div key={g}><h4>{g}</h4>{vis.map((it) => <a key={it[0]} href={'#' + it[0]} className={page === it[0] ? 'on' : ''}><Icon n={it[2]} />{it[1]}</a>)}</div> : null; })}
    </aside>
    <div className="col" onClick={() => menu && setMenu(false)}>
      <div className="top">
        <button className="iconbtn burger" onClick={() => setMenu(!menu)} aria-label="Menu"><Icon n="kanban" /></button>
        <span className="chip hide-s">Plant <b>{cfg?.plant || 'Plant 01'}</b></span><span className="chip hide-s">Shift <b>{shift()}</b></span><span className="sp" />
        <span className="chip"><i className={'dot ' + (live ? 'on' : '')} />{live ? 'Live' : 'Reconnecting…'}</span>
        {cfg?.authRequired && <span className="chip"><b>{user.name}</b> · {role}</span>}
        <button className="iconbtn" onClick={flip} title="Light / dark"><Icon n={theme === 'dark' ? 'sun' : 'moon'} /></button>
        {cfg?.authRequired && <button className="iconbtn" title="Sign out" onClick={() => { setToken(null); setUser(null); }}><Icon n="out" /></button>}
      </div>
      {q > 0 && <div className="banner">{q} action{q > 1 ? 's' : ''} saved on this device and waiting to be sent. They send automatically when the connection is back. <button className="mini" onClick={() => flushQueue()}>Retry now</button></div>}
      {!canWrite && <div className="banner info">Read-only account. You can look at everything but not change it.</div>}
      <main>{allowedPage && !ok(allowedPage) ? <p>Your role ({role}) does not have access to this page.</p> : view}</main>
    </div>
  </div>);
}
createRoot(document.getElementById('root')!).render(<App />);
