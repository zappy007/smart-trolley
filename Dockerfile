FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

FROM node:22-slim
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci
COPY backend ./
COPY --from=web /web/dist /app/frontend/dist
ENV SEED_DEMO=0 DEMO_MODE=0 ADMIN_PIN=1234 PORT=10000 WEB_DIR=/app/frontend/dist
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npx","tsx","src/server.ts"]
