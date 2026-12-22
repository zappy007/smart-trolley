import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import helmet from '@fastify/helmet';
import fstatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { seed, seedData } from './seed.ts';
import { addSocket, clients, notify, version, initBus } from './bus.ts';
import { overview } from './overview.ts';
import { authRoutes, auditAndIdempotency, verify, AUTH_ON, DEMO } from './auth.ts';
import { movementRoutes } from './movements.ts';
import { inboundRoutes } from './inbound.ts';
import { assetRoutes } from './assets.ts';
import { healthRoutes } from './health.ts';
import { ticketRoutes, generatePm } from './tickets.ts';
import { reportRoutes } from './reports.ts';
import { uploadRoutes } from './upload.ts';
import { ingestRoutes } from './ingest.ts';
import { masterRoutes } from './masters.ts';
import { settingsRoutes } from './settings.ts';

const db = await seed();
await initBus();
await generatePm(db);
setInterval(() => generatePm(db).catch(() => {}), 3600e3).unref();

const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'warn' }, trustProxy: true, bodyLimit: 1_000_000 });
await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'", "'unsafe-inline'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'], fontSrc: ["'self'", 'data:'], connectSrc: ["'self'", 'ws:', 'wss:'] } } });
await app.register(cors, { origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true });
await app.register(rateLimit, { max: Number(process.env.RATE_LIMIT || 3000), timeWindow: '1 minute', allowList: (req: any) => req.url.startsWith('/ws') });
await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
await app.register(websocket);

app.get('/api/health', async () => ({ ok: true, db: db.engine, wsClients: clients(), uptime: Math.round(process.uptime()) }));
app.get('/api/ready', async (_, r) => { try { await db.query('SELECT 1'); return { ready: true }; } catch { return r.code(503).send({ ready: false }); } });

authRoutes(app, db);
auditAndIdempotency(app, db);

let cache: { at: number; v: any; ver: number } | null = null;   // 500 open dashboards = 1 DB query per second
app.get('/api/overview', async () => {
  if (cache && cache.ver === version && Date.now() - cache.at < 1000) return cache.v;
  cache = { at: Date.now(), ver: version, v: await overview(db) }; return cache.v;
});
movementRoutes(app, db); inboundRoutes(app, db); assetRoutes(app, db); healthRoutes(app, db); ticketRoutes(app, db);
reportRoutes(app, db); uploadRoutes(app, db); ingestRoutes(app, db); settingsRoutes(app, db); masterRoutes(app, db);

app.post('/api/admin/reset-demo', async (_, reply) => {
  if (!DEMO) return reply.code(403).send({ error: 'Disabled outside demo mode' });
  await seedData(db); await generatePm(db); notify(['assets', 'movements', 'tickets', 'health', 'settings']); return { ok: true };
});

app.post('/api/admin/clear-data', async (req: any, reply) => {     // hand-over: wipe operational data, keep users, settings, areas, routes, codes
  if (req.body?.confirm !== 'CLEAR') return reply.code(422).send({ error: 'Send {"confirm":"CLEAR"}' });
  for (const t of ['movements', 'ticket_events', 'tickets', 'health_checks', 'health_sessions', 'health_not_found', 'scans', 'ingest_events', 'uploads', 'idempotency', 'assets', 'products'])
    await db.query(`DELETE FROM ${t}`);
  await db.query(`DELETE FROM events WHERE type<>'audit'`); await db.query(`INSERT INTO settings VALUES('seeded','true') ON CONFLICT DO NOTHING`);
  notify(['assets', 'movements', 'tickets', 'health']); return { ok: true };
});

if (process.env.TEST_ROUTES === '1') app.post('/api/_test/due', async (req: any) => { await db.query(`UPDATE assets SET next_pm_at=now()-interval '1 day' WHERE id=$1`, [req.body.id]); return { ok: true }; });

app.get('/ws', { websocket: true }, (socket, req: any) => {
  if (AUTH_ON && !verify(req.query?.token)) { socket.close(1008, 'login required'); return; }
  addSocket(socket); socket.send(JSON.stringify({ type: 'hello' }));
});

const web = path.resolve(process.env.WEB_DIR || '../frontend/dist');   // production: same server also serves the built frontend
if (existsSync(web)) { await app.register(fstatic, { root: web }); app.setNotFoundHandler((req, r) => (req.url.startsWith('/api/') ? r.code(404).send({ error: 'Not found' }) : r.sendFile('index.html'))); }

app.setErrorHandler((err: any, _req, reply) => { app.log.error(err); reply.code(err.statusCode || 500).send({ error: err.statusCode && err.statusCode < 500 ? err.message : 'Server error' }); });
const port = Number(process.env.PORT || 4000);
await app.listen({ port, host: '0.0.0.0' });
console.log(`API on :${port} (db: ${db.engine}, auth: ${AUTH_ON ? 'on' : 'OFF'}, demo: ${DEMO})`);
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { await app.close(); await db.close(); process.exit(0); });
