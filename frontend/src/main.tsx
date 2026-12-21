import { createRoot } from 'react-dom/client';
import './style.css';
import Overview from './Overview';

const nav = [['MONITOR', ['Overview', 'Kanban board', 'Trolley fleet']], ['OPERATE', ['Scan trolley / bin', 'Daily health check', 'NG feedback', 'Maintenance']], ['ANALYSE', ['Reports']]] as const;

createRoot(document.getElementById('root')!).render(
  <div className="app">
    <aside>
      <h1>Smart Trolley</h1><small>PLANT OPERATIONS</small>
      {nav.map(([g, items]) => (<div key={g}><h4>{g}</h4>{items.map((i) => <a key={i} className={i === 'Overview' ? 'on' : ''}>{i}</a>)}</div>))}
    </aside>
    <main><Overview /></main>
  </div>
);
