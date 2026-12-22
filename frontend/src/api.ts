/** One place for auth + offline safety. Every /api call gets the login token; every write gets a unique request id,
 *  so if a handheld loses Wi-Fi the action is saved on the device and re-sent later without ever being applied twice. */
const TK = 'st_token', QK = 'st_queue';
export const getToken = () => { try { return localStorage.getItem(TK); } catch { return null; } };
export const setToken = (t: string | null) => { try { t ? localStorage.setItem(TK, t) : localStorage.removeItem(TK); } catch {} };
const readQ = (): any[] => { try { return JSON.parse(localStorage.getItem(QK) || '[]'); } catch { return []; } };
const writeQ = (q: any[]) => { try { localStorage.setItem(QK, JSON.stringify(q)); } catch {} dispatchEvent(new Event('st-queue')); };
export const queueSize = () => readQ().length;
const uid = () => (crypto as any).randomUUID?.() || Math.random().toString(36).slice(2) + Date.now();
const raw = window.fetch.bind(window);
const auth = (h: any = {}) => { const t = getToken(); return t ? { ...h, authorization: 'Bearer ' + t } : h; };

window.fetch = async (input: any, init: any = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  if (!url.startsWith('/api/')) return raw(input, init);
  const write = (init.method || 'GET').toUpperCase() !== 'GET';
  const headers: any = auth({ ...(init.headers || {}) }); if (write && !headers['x-request-id']) headers['x-request-id'] = uid();
  try {
    const r = await raw(url, { ...init, headers });
    if (r.status === 401 && !url.includes('/auth/login')) { setToken(null); dispatchEvent(new Event('st-auth')); }
    return r;
  } catch (e) {
    if (!write || (init.body && typeof init.body !== 'string')) throw e;     // reads / file uploads just fail
    writeQ([...readQ(), { url, method: init.method, body: init.body, headers }]);
    return new Response(JSON.stringify({ queued: true, error: 'You are offline. The action is saved on this device and will be sent automatically.' }), { status: 202, headers: { 'content-type': 'application/json' } });
  }
};
let flushing = false;
export async function flushQueue() {
  if (flushing || !navigator.onLine) return; flushing = true;
  try {
    let q = readQ();
    while (q.length) {
      const it = q[0];
      try { const r = await raw(it.url, { method: it.method, body: it.body, headers: auth({ ...it.headers, authorization: undefined as any }) }); if (r.status === 401) break; }
      catch { break; }                                  // still offline: keep it and try later
      q = q.slice(1); writeQ(q);
    }
  } finally { flushing = false; }
}
addEventListener('online', flushQueue); setInterval(flushQueue, 15000);

export async function jpost(url: string, body: any = {}, method = 'POST') {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  let data: any = {}; try { data = await r.json(); } catch {}
  return { ok: r.ok, status: r.status, data, queued: !!data.queued };
}
export async function jget<T = any>(url: string): Promise<T> { return (await fetch(url)).json(); }
export async function download(url: string, name: string) {
  const r = await fetch(url); const b = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export const go = (h: string) => { location.hash = h; };
export const fmt = {
  hm: (t: any) => (t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'),
  dt: (t: any) => (t ? new Date(t).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'),
  d: (t: any) => (t ? new Date(t).toLocaleDateString([], { day: '2-digit', month: 'short' }) : '—'),
  age: (m: number) => (m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`),
  st: (s: string) => (s || '').replace(/_/g, ' '),
};
