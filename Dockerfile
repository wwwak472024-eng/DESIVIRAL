FROM node:24-slim

# better-sqlite3 falls back to a source build when no prebuilt binary matches
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json bun.lock ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data

# Mount the platform volume at /data or the SQLite DB, VAPID keys and uploads are lost on restart
VOLUME /data
EXPOSE 3000

CMD ["node", "server.ts"]
