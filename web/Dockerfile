# Base image pinned to a patched release: Node 24.24.0 (latest of the 24 line,
# security release) on Alpine 3.24. Move this pin deliberately, never back to a
# floating tag.
ARG NODE_IMAGE=node:24.24.0-alpine3.24

FROM ${NODE_IMAGE} AS builder

# pnpm version comes from package.json "packageManager" via corepack
RUN corepack enable
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV NEXT_TELEMETRY_DISABLED=1

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .

# Build-time env vars for Next.js (NEXT_PUBLIC_* are inlined at build).
# We deliberately do NOT pass any API key here — the browser chat client
# authenticates with the user's session token (see /api/auth/login).
ARG NEXT_PUBLIC_PROXY_URL=http://localhost:3200
ENV NEXT_PUBLIC_PROXY_URL=$NEXT_PUBLIC_PROXY_URL
# Repo-root VERSION is outside this build context — passed in by compose.
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION

RUN pnpm run build

# --- Runtime (standalone server: no pnpm, no node_modules beyond the trace) ---
FROM ${NODE_IMAGE}

# Change OS_PATCHES (e.g. to the date) to force this layer to re-run and pick
# up new Alpine security patches without waiting for a new base image.
ARG OS_PATCHES=none
# npm, npx, corepack and yarn are not needed at runtime.
RUN echo "os patches: ${OS_PATCHES}" \
 && apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Bind on all interfaces: Docker sets HOSTNAME to the container id, which would
# make the standalone server listen on the container IP only.
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

# App files are owned by root and only readable by the runtime user; the only
# writable path is Next's cache (a tmpfs in docker-compose.yml).
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
RUN mkdir -p .next/cache && chown node:node .next/cache

# Unprivileged user from the node image (uid/gid 1000).
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/login >/dev/null || exit 1

CMD ["node", "server.js"]
