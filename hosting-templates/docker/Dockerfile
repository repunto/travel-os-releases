# Travel-OS Production Dockerfile (Node 24 + Astro Standalone)
FROM node:24-alpine AS builder
WORKDIR /app

COPY package*.json ./
COPY vendor ./vendor
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY . .
ENV NODE_ENV=production
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4321

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/vendor ./vendor
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY --from=builder /app/src/content ./src/content
COPY --from=builder /app/repunto.config.* ./

RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 4321

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4321/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "./dist/server/entry.mjs"]
