/**
 * Realtime hub. Any write calls notify(['assets','movements',...]).
 * Notifications are coalesced (250 ms) so a burst of 1000 scans = a few pushes.
 * Clients receive {type:'changed', topics:[...]} and refetch only what they show.
 * Several servers behind a load balancer: set REDIS_URL and every change is relayed to all of them.
 */
const sockets = new Set<any>();
let pending = new Set<string>();
let timer: NodeJS.Timeout | null = null;
let pub: any = null;
export let version = 0;

export const addSocket = (s: any) => { sockets.add(s); s.on('close', () => sockets.delete(s)); };
export const clients = () => sockets.size;

function deliver(topics: string[]) {
  version++; topics.forEach((t) => pending.add(t));
  if (timer) return;
  timer = setTimeout(() => {
    const msg = JSON.stringify({ type: 'changed', topics: [...pending], at: Date.now() });
    pending = new Set(); timer = null;
    for (const s of sockets) { try { s.send(msg); } catch {} }
  }, 250);
}
export async function initBus() {
  const url = process.env.REDIS_URL; if (!url) return;
  const { default: Redis } = await import('ioredis');
  pub = new Redis(url); const sub = new Redis(url);
  pub.on('error', () => {}); sub.on('error', () => {});
  await sub.subscribe('st:changed'); sub.on('message', (_c: string, m: string) => deliver(JSON.parse(m)));
  console.log('Realtime relay: Redis');
}
export function notify(topics: string[]) { if (pub) pub.publish('st:changed', JSON.stringify(topics)).catch(() => deliver(topics)); else deliver(topics); }
