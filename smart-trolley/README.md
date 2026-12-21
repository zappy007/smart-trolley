# Smart Trolley
Backend (Fastify + PostgreSQL, WebSocket live updates) and frontend (React + Vite).
Built step by step from the v1.5 screen designs. Status: Step 2 (Overview) done.

## Run in the cloud (no local setup)
Render: New > Blueprint > pick this repo. It builds the Dockerfile and creates the database.
## Run with Docker anywhere
`docker build -t smart-trolley . && docker run -p 10000:10000 smart-trolley` (embedded DB), or add `-e DATABASE_URL=postgres://...`
