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
ENV PORT=10000 WEB_DIR=/app/frontend/dist
EXPOSE 10000
CMD ["npx","tsx","src/server.ts"]
