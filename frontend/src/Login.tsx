import { useEffect, useState } from 'react';
import { jpost, setToken } from './api';

export default function Login({ cfg, onLogin }: { cfg: any; onLogin: (u: any) => void }) {
  const [username, setU] = useState(''), [pin, setP] = useState(''), [err, setErr] = useState(''), [users, setUsers] = useState<any[]>([]), [busy, setBusy] = useState(false);
  useEffect(() => { if (cfg?.demo) fetch('/api/auth/demo-users').then((r) => r.json()).then((d) => Array.isArray(d) && setUsers(d)); }, [cfg]);
  const submit = async (u = username, p = pin) => {
    setBusy(true); setErr(''); const r = await jpost('/api/auth/login', { username: u, pin: p }); setBusy(false);
    if (!r.ok) return setErr(r.data.error || 'Login failed'); setToken(r.data.token); onLogin(r.data.user);
  };
  return (<div className="login">
    <div className="login-box">
      <svg className="ic big" viewBox="0 0 24 24"><path d="M12 2l8.5 5v10L12 22l-8.5-5V7zM12 12l8.5-5M12 12v10M12 12L3.5 7" /></svg>
      <span className="eyebrow">Plant operations</span><h2>Smart Trolley</h2><p className="muted">Sign in with your username and PIN.</p>
      <label>Username</label><input value={username} onChange={(e) => setU(e.target.value)} autoFocus autoCapitalize="none" />
      <label>PIN</label><input type="password" value={pin} inputMode="numeric" onChange={(e) => setP(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      {err && <p className="red">{err}</p>}
      <div className="row"><button className="pri" disabled={busy || !username || !pin} onClick={() => submit()}>Sign in</button></div>
      {users.length > 0 && <><h4>Demo accounts · PIN 1234</h4><div className="quick">{users.map((u) => <button key={u.username} onClick={() => submit(u.username, '1234')}>{u.name} · {u.role}</button>)}</div></>}
    </div>
  </div>);
}
