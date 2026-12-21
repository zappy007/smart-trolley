import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import './style.css';
import Overview from './Overview';
import Scan from './Scan';
import Outbound from './Outbound';

const pages: Record<string, [string, () => JSX.Element]> = {
  overview: ['Overview', Overview], scan: ['Scan trolley / bin', Scan], move: ['Move / scan', Outbound],
};
const nav = [['MONITOR', ['overview']], ['OPERATE', ['scan', 'move']]] as const;
const soon = ['Kanban board', 'Trolley fleet', 'Daily health check', 'NG feedback', 'Maintenance', 'Reports'];

function App() {
  const [h, setH] = useState(location.hash.slice(1) || 'overview');
  useEffect(() => { const f = () => setH(location.hash.slice(1) || 'overview'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const Page = (pages[h] || pages.overview)[1];
  return (<div className="app">
    <aside><h1>Smart Trolley</h1><small>PLANT OPERATIONS</small>
      {nav.map(([g, ids]) => (<div key={g}><h4>{g}</h4>{ids.map((id) => <a key={id} href={'#' + id} className={h === id ? 'on' : ''}>{pages[id][0]}</a>)}</div>))}
      <h4>COMING NEXT</h4>{soon.map((s) => <a key={s} className="dim">{s}</a>)}
    </aside>
    <main><Page /></main>
  </div>);
}
createRoot(document.getElementById('root')!).render(<App />);
