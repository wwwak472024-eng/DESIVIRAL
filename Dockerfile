FROM node:24-slim

# better-sqlite3 falls back to a source build when no prebuilt binary matches
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
# The npm lockfile pins the exact versions verified locally; ci refuses to re-resolve them
COPY package.json package-lock.json bun.lock ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data

# Persistence is configured on the platform, not here: Railway rejects a Dockerfile
# VOLUME, so attach its volume at /data and the SQLite DB, VAPID keys and uploads survive restarts.
EXPOSE 3000

CMD ["node", "server.ts"]
