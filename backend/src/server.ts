import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { seed } from './seed.ts';
import { addSocket, clients, notify, version } from './bus.ts';
import { movementRoutes } from './movements.ts';
import { ensureRefData } from './seed.ts';
import { inboundRoutes } from './inbound.ts';
import { overview } from './overview.ts';
import fstatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';

const db = await seed();
const app = Fastify({ logger: { level: 'warn' } });
await app.register(cors, { origin: true });
await app.register(websocket);

app.get('/api/health', async () => ({ ok: true, db: db.engine, wsClients: clients() }));

// tiny 1-second cache: 500 dashboards polling/refetching = 1 DB query per second
let cache: { at: number; v: any; ver: number } | null = null;
app.get('/api/overview', async () => {
  if (cache && cache.ver === version && Date.now() - cache.at < 1000) return cache.v;
  cache = { at: Date.now(), ver: version, v: await overview(db) };
  return cache.v;
});

await ensureRefData(db);
movementRoutes(app, db);
inboundRoutes(app, db);

app.get('/ws', { websocket: true }, (socket) => { addSocket(socket); socket.send(JSON.stringify({ type: 'hello' })); });

// DEMO ONLY (step 1): prove live updates. Moves one asset's status and pushes to all screens.
app.post('/api/dev/touch', async () => {
  await db.query(`UPDATE assets SET status = CASE WHEN status='available' THEN 'in_use' ELSE 'available' END, status_since=now()
                  WHERE id = (SELECT id FROM assets WHERE active AND status IN ('available','in_use') ORDER BY random() LIMIT 1)`);
  notify(['assets']); return { ok: true };
});

// production: the same server also serves the built frontend (one service, one URL)
const web = path.resolve(process.env.WEB_DIR || '../frontend/dist');
if (existsSync(web)) { await app.register(fstatic, { root: web }); app.setNotFoundHandler((_, r) => r.sendFile('index.html')); }

const port = Number(process.env.PORT || 4000);
await app.listen({ port, host: '0.0.0.0' });
console.log(`API on :${port} (db: ${db.engine})`);
