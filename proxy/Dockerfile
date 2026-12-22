# Base image pinned to a patched release: Node 24.24.0 (latest of the 24 line,
# security release) on Alpine 3.24. Move this pin deliberately, never back to a
# floating tag.
ARG NODE_IMAGE=node:24.24.0-alpine3.24

# --- Dependencies (pnpm lives only in the build stages) ---
FROM ${NODE_IMAGE} AS deps
# pnpm version comes from package.json "packageManager" via corepack
RUN corepack enable
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM deps AS builder
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY src/ ./src/
RUN pnpm run build

FROM deps AS prod-deps
RUN pnpm install --frozen-lockfile --prod

# --- Runtime ---
FROM ${NODE_IMAGE}

# Change OS_PATCHES (e.g. to the date) to force this layer to re-run and pick
# up new Alpine security patches without waiting for a new base image.
ARG OS_PATCHES=none
# poppler-utils provides pdftoppm for PDF→PNG conversion. npm, npx, corepack
# and yarn are not needed at runtime, so they are removed from the image.
RUN echo "os patches: ${OS_PATCHES}" \
 && apk upgrade --no-cache \
 && apk add --no-cache poppler-utils \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*

WORKDIR /app

# Everything below is owned by root and only readable by the runtime user.
COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

# Migration runner + migration files. These ship with the runtime image so
# `docker compose exec proxy node scripts/migrate.mjs` (called by
# upgradeWingman.sh) finds everything it needs.
COPY scripts/ ./scripts/
COPY src/db/migrations/ ./src/db/migrations/
COPY src/db/schema.sql ./src/db/schema.sql

ARG APP_VERSION=0.0.0
RUN echo "$APP_VERSION" > ./VERSION

ENV NODE_ENV=production
ENV PROXY_PORT=3200

# Unprivileged user from the node image (uid/gid 1000).
USER node

EXPOSE 3200

# /health answers 200/503 only to loopback callers without forwarding headers
# (or a valid API key); this runs inside the container, so it is loopback.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3200/health >/dev/null || exit 1

# Apply pending migrations before serving (idempotent; aborts start on failure)
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node dist/server.js"]
