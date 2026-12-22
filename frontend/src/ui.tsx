import { ReactNode, useEffect, useState } from 'react';

export const Header = ({ eyebrow, title, sub, actions }: { eyebrow: string; title: string; sub?: string; actions?: ReactNode }) => (
  <header><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2>{sub && <p>{sub}</p>}</div>{actions && <div className="actions">{actions}</div>}</header>
);
export const Modal = ({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) => (
  <div className="overlay" onMouseDown={onClose}><div className="modal" onMouseDown={(e) => e.stopPropagation()}><h3>{title}<button className="x" onClick={onClose}>✕</button></h3>{children}</div></div>
);
export const Stat = ({ label, value, sub, c, warn, onClick }: { label: string; value: any; sub?: string; c?: string; warn?: boolean; onClick?: () => void }) => (
  <div className={'tile' + (warn ? ' warn' : '') + (onClick ? ' link' : '')} onClick={onClick}><span>{label}</span><b style={c ? { color: c } : undefined}>{value}</b>{sub && <small>{sub}</small>}</div>
);
export const Bar = ({ pct, color = 'var(--accent)' }: { pct: number; color?: string }) => <div className="pbar"><i style={{ width: Math.max(0, Math.min(100, pct)) + '%', background: color }} /></div>;
export function useToast() {
  const [t, set] = useState<{ m: string; bad?: boolean } | null>(null);
  useEffect(() => { if (!t) return; const x = setTimeout(() => set(null), 4500); return () => clearTimeout(x); }, [t]);
  return { toast: t ? <div className={'toast' + (t.bad ? ' bad' : '')}>{t.m}</div> : null, say: (m: string, bad = false) => set({ m, bad }) };
}
export const Pill = ({ s, children }: { s?: string; children: ReactNode }) => <span className={'pill' + (s ? ' st-' + s : '')}>{children}</span>;
export const useUser = () => { const [u] = useState<any>(() => (window as any).__user); return u; };
