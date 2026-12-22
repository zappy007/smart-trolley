# Smart Trolley Management System

Plant trolley and bin tracking: overview, kanban, scan, outbound, inbound with QC judgement, daily health check, NG repair loop, preventive maintenance, reports, data import, reader API, roles and audit log. Changes appear on every open screen within about a second.

**Stack:** Node 22 + TypeScript, Fastify, PostgreSQL, WebSocket live updates, React + Vite. No build step for the backend (`tsx`).

## Run
- **Cloud (Render):** New > Blueprint > pick this repo. Builds the Dockerfile and creates the database.
- **Any server:** `docker compose up -d --build` (edit values marked CHANGE in `docker-compose.yml` first).
- **Developer machine:** `cd frontend && npm ci && npm run build`, then `cd ../backend && npm ci && WEB_DIR=../frontend/dist npx tsx src/server.ts` → http://localhost:10000 (embedded database, demo data, demo accounts PIN `1234`).
- **Frontend dev:** `cd frontend && npm run dev` (proxy to the API on its own port).

## First login
The app starts **empty (all numbers 0)**. Username `admin`, PIN from `ADMIN_PIN` (default in this repo: `1234`, change it in Settings > Users). Add data from Admin > Add trolley / bin or Data import.
To load demo data instead: `SEED_DEMO=1 DEMO_MODE=1`. To wipe an existing copy: Settings > Clear all data.

## Going live (not a demo)
1. `DEMO_MODE=0` removes quick-login buttons, the sample reader key and the reset button.
2. `SEED_DEMO=0` starts empty. Set `ADMIN_PIN` (otherwise a random PIN is printed once in the log). Load data from **Admin › Data import**, or POST to the API.
3. Set `AUTH_SECRET` (long random), `INGEST_API_KEY`, `DATABASE_URL`, `TZ`.
4. Put it behind HTTPS (reverse proxy / load balancer). Set `CORS_ORIGIN` only if the UI is served from another origin.
5. Back up Postgres with `pg_dump` on a schedule. Everything (assets, tickets, audit, settings) lives in the database.
6. More than one app server: set `REDIS_URL` so live updates reach clients on every server. The app is otherwise stateless.

## Environment
`DATABASE_URL` (Postgres; empty = embedded PGlite in `PGLITE_DIR`) · `PORT` · `WEB_DIR` · `AUTH_SECRET` · `AUTH_REQUIRED` (0 = no login) · `DEMO_MODE` · `DEMO_PIN` · `ADMIN_PIN` · `SEED_DEMO` · `INGEST_API_KEY` · `REDIS_URL` · `CORS_ORIGIN` · `RATE_LIMIT` · `LOG_LEVEL` · `TZ` · `MIN_PASSWORD_LENGTH` (default 4; use 12 in production)

## Screens
Overview · Kanban · Trolley fleet · Overdue · Scan (camera or typed) · Outbound · Inbound · Approvals · Movement history · Products & materials (load verification) · Daily health check · NG feedback · Maintenance · Reports (PM and movement) · Plant setup (locations, products) · Add trolley / bin · Readers & tags · Data import (column mapping and preview) · Settings (thresholds, rule switches, compatibility, routes, users with locations, codes) · Audit log.
Camera scanning needs the site to be served over https (Render and any normal reverse proxy are).

## Roles
admin (everything) · supervisor (approvals, shift sign-off, add assets, import) · operator (moves, receipts, checks, accept repairs) · repair (assign/repair tickets) · qc (hold release, PM QA release) · viewer (read only). Rules: `backend/src/auth.ts`.

## Data in
- **Screens:** every operation is a screen.
- **Excel/CSV:** Admin › Data import (areas, products, trolleys/bins; templates provided; re-upload updates by ID).
- **Readers / scanners:** `POST /api/ingest/scan` with header `x-api-key`:
  `{"events":[{"event_id":"g1-001","reader_id":"GATE-1","tag":"E200-3412-0003","area":"ASSEMBLY","ts":"2026-01-01T08:00:00Z"}]}` → `{accepted,duplicates,moved,unknown,invalid}`. Duplicate `event_id`s are ignored, so retries are safe.
- **Data out:** Reports page (Excel/CSV for assets, movements, tickets, health, PM).

## Reliability
- Writes carry an `x-request-id`; a repeated id returns the first result (no double bookings after a retry).
- The browser queues writes made while offline and sends them when the connection returns.
- Every change is in the audit log (Admin › Audit log).

## Tests
`cd backend && TEST_ROUTES=1 PGLITE_DIR=memory PORT=4060 npx tsx src/server.ts &` then `BASE=http://localhost:4060 npx tsx src/test.ts` (147 checks).

## Known gaps
No photo upload on defects. Offline mode queues writes but does not cache screens for reading. Tested on the embedded Postgres engine and the Redis relay in the build environment; run it once against your real PostgreSQL before go-live.
