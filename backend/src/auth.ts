import crypto from 'node:crypto';
import { one, all, Q } from './db.ts';

export const AUTH_ON = process.env.AUTH_REQUIRED !== '0';
export const DEMO = process.env.DEMO_MODE !== '0';       // demo = quick-login buttons + sample reader key. Set DEMO_MODE=0 in production.
const SECRET = process.env.AUTH_SECRET || 'dev-only-secret-change-me';
if (!process.env.AUTH_SECRET && !DEMO) console.warn('WARNING: set AUTH_SECRET in production');

export const hashPin = (pin: string) => { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(String(pin), s, 32).toString('hex'); };
export const checkPin = (pin: string, stored: string) => {
  const [s, h] = stored.split(':'); const a = Buffer.from(crypto.scryptSync(String(pin), s, 32).toString('hex')); const b = Buffer.from(h);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
export const sign = (p: object) => { const b = Buffer.from(JSON.stringify(p)).toString('base64url'); return b + '.' + crypto.createHmac('sha256', SECRET).update(b).digest('base64url'); };
export function verify(t?: string) {
  if (!t) return null; const [b, s] = t.split('.'); if (!b || !s) return null;
  const ok = crypto.createHmac('sha256', SECRET).update(b).digest('base64url'); if (ok.length !== s.length || !crypto.timingSafeEqual(Buffer.from(ok), Buffer.from(s))) return null;
  const p = JSON.parse(Buffer.from(b, 'base64url').toString()); return p.exp > Date.now() ? p : null;
}

// [methods, path, roles allowed]. First match wins. Anything not listed: any logged-in role may do it.
export const MIN_PW = Number(process.env.MIN_PASSWORD_LENGTH) || 4;   // set 12 in production
const RULES: [string, RegExp, string[]][] = [
  ['ANY', /^\/api\/(audit|users|admin)/, ['admin']],
  ['W', /^\/api\/(upload|settings|routes|rejection-codes|pm\/generate|readers|products|areas)/, ['admin', 'supervisor']],
  ['POST', /^\/api\/assets$/, ['admin', 'supervisor']], ['PATCH', /^\/api\/assets\//, ['admin', 'supervisor']],
  ['POST', /^\/api\/assets\/[^/]+\/(commission|release)/, ['admin', 'supervisor', 'qc']],
  ['POST', /^\/api\/assets\/[^/]+\/tag$/, ['admin', 'supervisor']],
  ['POST', /^\/api\/movements\/\d+\/(approve|reject)/, ['admin', 'supervisor']],
  ['POST', /^\/api\/tickets\/\d+\/release/, ['admin', 'supervisor', 'qc']],
  ['POST', /^\/api\/tickets\/\d+\/(assign|start|repaired|test|waiting)/, ['admin', 'supervisor', 'repair']],
  ['POST', /^\/api\/tickets\/\d+\/(accept|reopen|close)/, ['admin', 'supervisor', 'operator', 'qc']],
  ['POST', /^\/api\/health-check\/(signoff|bulk-ok)/, ['admin', 'supervisor']],
];
export const allowed = (method: string, url: string, role: string) => {
  for (const [m, re, roles] of RULES) if ((m === 'ANY' || (m === 'W' ? method !== 'GET' : m === method)) && re.test(url)) return roles.includes(role);
  return role !== 'viewer' || method === 'GET';
};

const PUBLIC = [/^\/api\/health$/, /^\/api\/ready$/, /^\/api\/auth\/(login|demo-users)/, /^\/api\/config/, /^\/api\/ingest\//];

export function authRoutes(app: any, db: Q) {
  app.addHook('onRequest', async (req: any, reply: any) => {
    const url = req.url.split('?')[0];
    if (!url.startsWith('/api/') || PUBLIC.some((r) => r.test(url))) return;
    if (!AUTH_ON) { req.user = { id: 0, name: 'operator', role: 'admin' }; return; }
    const p = verify((req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!p) return reply.code(401).send({ error: 'Login required' });
    const u = await one(db, 'SELECT id,name,role,areas FROM users WHERE id=$1 AND active', [p.id]);
    if (!u) return reply.code(401).send({ error: 'Account is deactivated. Sign in again' });
    p.role = u.role; p.name = u.name; p.areas = u.areas || [];
    if (!allowed(req.method, url, p.role)) return reply.code(403).send({ error: `Role “${p.role}” is not allowed to do this` });
    req.user = p;
  });
  app.get('/api/config', async () => ({ plant: (await one(db, `SELECT value FROM settings WHERE key='plant_name'`))?.value ?? 'Plant 01', demo: DEMO, authRequired: AUTH_ON, minPassword: MIN_PW }));
  app.get('/api/auth/demo-users', async (_: any, r: any) => DEMO ? all(db, 'SELECT username,name,role FROM users WHERE active ORDER BY id') : r.code(404).send({ error: 'Not available' }));
  app.post('/api/auth/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req: any, reply: any) => {
    const u = await one(db, 'SELECT * FROM users WHERE username=$1 AND active', [String(req.body?.username || '').toLowerCase()]);
    if (!u || !checkPin(req.body?.pin, u.pin_hash)) return reply.code(401).send({ error: 'Wrong username or PIN' });
    const user = { id: u.id, name: u.name, role: u.role };
    return { token: sign({ ...user, exp: Date.now() + 12 * 3600e3 }), user };
  });
  app.get('/api/auth/me', async (req: any) => req.user);
  app.get('/api/staff', async () => all(db, `SELECT name,role FROM users WHERE active AND role IN ('repair','supervisor','admin') ORDER BY name`));
  app.get('/api/users', async () => all(db, 'SELECT id,username,name,role,active,areas FROM users ORDER BY id'));
  app.post('/api/users', async (req: any, reply: any) => {
    const b = req.body; if (!b.username || !b.name || !b.pin || !['admin', 'supervisor', 'operator', 'repair', 'qc', 'viewer'].includes(b.role)) return reply.code(422).send({ error: 'username, name, pin and a valid role are required' });
    if (String(b.pin).length < MIN_PW) return reply.code(422).send({ error: `Password must be at least ${MIN_PW} characters` });
    try { return await one(db, 'INSERT INTO users(username,name,role,pin_hash) VALUES($1,$2,$3,$4) RETURNING id,username,name,role,active', [b.username.toLowerCase(), b.name, b.role, hashPin(b.pin)]); }
    catch { return reply.code(409).send({ error: 'Username already exists' }); }
  });
  app.put('/api/users/:id', async (req: any, reply: any) => {
    const b = req.body;
    if (b.pin && String(b.pin).length < MIN_PW) return reply.code(422).send({ error: `Password must be at least ${MIN_PW} characters` });
    if (Array.isArray(b.areas)) await db.query('UPDATE users SET areas=$2 WHERE id=$1', [req.params.id, JSON.stringify(b.areas)]);
    if (b.pin) await db.query('UPDATE users SET pin_hash=$2 WHERE id=$1', [req.params.id, hashPin(b.pin)]);
    if (b.role) await db.query('UPDATE users SET role=$2 WHERE id=$1', [req.params.id, b.role]);
    if (b.active !== undefined) await db.query('UPDATE users SET active=$2 WHERE id=$1', [req.params.id, !!b.active]);
    return { ok: true };
  });
  app.get('/api/audit', async (req: any) => all(db, `SELECT id,at,by_user,asset_id,payload FROM events WHERE type='audit' ORDER BY id DESC LIMIT $1`, [Math.min(Number(req.query.limit) || 100, 500)]));
}

export function auditAndIdempotency(app: any, db: Q) {
  app.addHook('preHandler', async (req: any, reply: any) => {   // offline devices retry with the same x-request-id: replay, never double-apply
    const k = req.headers['x-request-id']; if (!k || req.method === 'GET') return;
    const r = await one(db, 'SELECT status, body FROM idempotency WHERE key=$1', [String(k)]);
    if (r) { reply.code(r.status).header('x-idempotent-replay', '1').type('application/json').send(r.body); return reply; }
  });
  app.addHook('onSend', async (req: any, reply: any, payload: any) => {
    const k = req.headers['x-request-id'];
    if (k && req.method !== 'GET' && reply.statusCode < 500 && typeof payload === 'string')
      await db.query('INSERT INTO idempotency(key,status,body) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [String(k), reply.statusCode, payload]).catch(() => {});
    return payload;
  });
  app.addHook('onResponse', async (req: any, reply: any) => {
    const url = req.url.split('?')[0];
    if (req.method === 'GET' || !url.startsWith('/api/') || /^\/api\/(auth|ingest)/.test(url)) return;
    db.query(`INSERT INTO events(type,asset_id,by_user,payload) VALUES('audit',$1,$2,$3)`, [req.body?.asset_id || req.params?.id || null, req.user?.name || null, JSON.stringify({ m: req.method, p: url, s: reply.statusCode })]).catch(() => {});
  });
  setInterval(() => db.query(`DELETE FROM idempotency WHERE at < now() - interval '2 days'`).catch(() => {}), 3600e3).unref();
}
