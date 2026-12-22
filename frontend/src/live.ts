import { useEffect, useState } from 'react';
import { getToken } from './api';

/** Fetch `url`, and refetch automatically whenever the server pushes a change for one of `topics`. */
export function useLive<T>(url: string, topics: string[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    let dead = false, ws: WebSocket, retry: any;
    const load = () => fetch(url).then((r) => r.json()).then((d) => !dead && !d?.error && setData(d)).catch(() => {});
    const connect = () => {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${encodeURIComponent(getToken() || '')}`);
      ws.onopen = () => { setLive(true); load(); };
      ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'changed' && (!topics.length || m.topics.some((t: string) => topics.includes(t)))) load(); };
      ws.onclose = () => { setLive(false); if (!dead) retry = setTimeout(connect, 2500); };
    };
    setData(null); load(); connect();
    return () => { dead = true; clearTimeout(retry); ws?.close(); };
  }, [url]);
  return { data, live };
}
