/**
 * Realtime hub. Any write calls notify(['assets','movements',...]).
 * Notifications are coalesced (250 ms) so a burst of 1000 scans = a few pushes.
 * Clients receive {type:'changed', topics:[...]} and refetch only what they show.
 * Multi-server: set REDIS_URL later and relay through Redis pub/sub (hook below).
 */
const sockets = new Set<any>();
let pending = new Set<string>();
let timer: NodeJS.Timeout | null = null;

export const addSocket = (s: any) => { sockets.add(s); s.on('close', () => sockets.delete(s)); };
export const clients = () => sockets.size;

export let version = 0;
export function notify(topics: string[]) {
  version++;
  topics.forEach((t) => pending.add(t));
  if (timer) return;
  timer = setTimeout(() => {
    const msg = JSON.stringify({ type: 'changed', topics: [...pending], at: Date.now() });
    pending = new Set(); timer = null;
    for (const s of sockets) { try { s.send(msg); } catch {} }
  }, 250);
}
