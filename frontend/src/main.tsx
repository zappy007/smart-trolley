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
import { useLive } from './live';

const I: Record<string, string> = {
  inbound: 'M21 12H7m5-5l-5 5 5 5M3 5v14', overview: 'M3 12l9-8 9 8M5 10v10h14V10', scan: 'M4 7V4h3M20 7V4h-3M4 17v3h3M20 17v3h-3M7 12h10', move: 'M3 12h14m-5-5l5 5-5 5M21 5v14',
  kanban: 'M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v13h-4z', fleet: 'M3 7h13v9H3zM16 10h3l2 3v3h-5M7 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM17 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z',
  check: 'M9 12l2 2 4-4M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', ng: 'M12 3l10 18H2zM12 10v4M12 17v.5', tool: 'M14 6a4 4 0 005 5l-9 9a2 2 0 01-3-3l9-9a4 4 0 00-2-2z', report: 'M5 3h10l4 4v14H5zM9 13h6M9 17h6M9 9h3',
  sun: 'M12 4V2m0 20v-2M4 12H2m20 0h-2M6 6L4.5 4.5M19.5 19.5L18 18M6 18l-1.5 1.5M19.5 4.5L18 6M12 17a5 5 0 100-10 5 5 0 000 10z', moon: 'M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z',
};
const Icon = ({ n }: { n: string }) => <svg className="ic" viewBox="0 0 24 24"><path d={I[n]} /></svg>;

const pages: Record<string, [string, string, () => any]> = { overview: ['Overview', 'overview', Overview], scan: ['Scan trolley / bin', 'scan', Scan], move: ['Outbound · Move', 'move', Outbound], inbound: ['Inbound · Receipt', 'inbound', Inbound] };
const nav = [['MONITOR', ['overview']], ['OPERATE', ['scan', 'move', 'inbound']]] as const;
const soon: [string, string][] = [['Kanban board', 'kanban'], ['Trolley fleet', 'fleet'], ['Daily health check', 'check'], ['NG feedback', 'ng'], ['Maintenance', 'tool'], ['Reports', 'report']];
const shift = () => { const h = new Date().getHours(); return h >= 6 && h < 14 ? 'Shift A · 06:00–14:00' : h >= 14 && h < 22 ? 'Shift B · 14:00–22:00' : 'Shift C · 22:00–06:00'; };

function App() {
  const [h, setH] = useState(location.hash.slice(1) || 'overview');
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || 'light');
  const { live } = useLive<any>('/api/health', ['assets']);
  useEffect(() => { const f = () => setH(location.hash.slice(1) || 'overview'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const flip = () => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch {} };
  const Page = (pages[h] || pages.overview)[2];
  return (<div className="app">
    <aside>
      <div className="brand"><svg className="ic" viewBox="0 0 24 24"><path d="M12 2l8.5 5v10L12 22l-8.5-5V7zM12 12l8.5-5M12 12v10M12 12L3.5 7" /></svg><div><h1>Smart Trolley</h1><small>PLANT OPERATIONS</small></div></div>
      {nav.map(([g, ids]) => (<div key={g}><h4>{g}</h4>{ids.map((id) => <a key={id} href={'#' + id} className={h === id ? 'on' : ''}><Icon n={pages[id][1]} />{pages[id][0]}</a>)}</div>))}
      <h4>COMING NEXT</h4>{soon.map(([s, i]) => <a key={s} className="dim"><Icon n={i} />{s}</a>)}
    </aside>
    <div className="col">
      <div className="top">
        <span className="chip">Plant <b>Plant 01</b></span><span className="chip"><b>{shift()}</b></span><span className="sp" />
        <span className="chip"><i className={'dot ' + (live ? 'on' : '')} />{live ? 'Live' : 'Reconnecting…'}</span>
        <button className="iconbtn" onClick={flip} title="Switch light / dark theme"><Icon n={theme === 'dark' ? 'sun' : 'moon'} /></button>
      </div>
      <main><Page /></main>
    </div>
  </div>);
}
createRoot(document.getElementById('root')!).render(<App />);
