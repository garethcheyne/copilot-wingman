<p align="center">
  <img src="assets/wingman-ai.png" alt="Wingman" width="200" />
</p>

<h1 align="center">Wingman</h1>

<p align="center">
  <strong>Built for Copilot &mdash; with Copilot.</strong>
</p>

<p align="center">
  <em>A self-hosted AI proxy &amp; chat UI powered by your GitHub Copilot subscription &mdash; coded almost entirely with the same models it ships.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16-black?logo=next.js" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/Express-5-blue?logo=express" alt="Express 5" />
  <img src="https://img.shields.io/badge/TypeScript-6%20%7C%207-blue?logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker" alt="Docker" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL" />
</p>

---

Wingman gives you a private, self-hosted chat interface that routes through GitHub Copilot's model catalog — the same models powering VS Code Copilot, accessible from a clean web UI. No additional API keys required, just your existing GitHub Copilot subscription.

## Features

- **Full model catalog** — GPT-4o, Claude Opus/Sonnet, Gemini, and every model GitHub Copilot supports
- **Streaming responses** — real-time token streaming with markdown rendering
- **Markdown rendering** — headings, code blocks with syntax highlighting & copy button, tables, lists, blockquotes
- **Vision support** — paste, drag-drop, or upload images and PDFs directly into chat (PDFs rendered to per-page images automatically)
- **API PDF support** — API consumers can send `data:application/pdf;base64,...` in the `images` array; the proxy renders pages server-side
- **Session persistence** — conversations stored in PostgreSQL with sidebar navigation
- **GitHub Device OAuth** — authenticate with GitHub the same way VS Code does
- **Secure sign-in** — email and password with mandatory two-factor (authenticator app + backup codes), via Better Auth
- **API keys** — OpenAI-compatible `/api/chat/completions` for your own apps, each key limited to model families, a rate, an expiry, and the IPs and origins it may be used from
- **Guided setup** — first-run wizard walks through account creation and GitHub connection
- **Admin dashboard** — monitor usage, manage connections, view request logs
- **Docker-ready** — single `docker compose up` to run everything
- **One settings file** — everything, local dev included, is configured in `.env`

## Architecture

```
┌──────────────┐     ┌──────────────┐     ┌──────────────────┐
│   Web UI     │───▶│ Proxy API  │────▶│  GitHub Copilot │
│  (Next.js)   │     │  (Express)   │     │    Models API    │
│  Port 3000   │     │  Port 3200   │     └──────────────────┘
└──────────────┘     └──────┬───────┘
                            │
                     ┌──────┴──────┐
                     │ PostgreSQL  │
                     │  Port 5440  │
                     └─────────────┘
```

## Quick Start

### Prerequisites

- [Docker](https://docs.docker.com/get-docker/) & Docker Compose
- A [GitHub Copilot](https://github.com/features/copilot) subscription (Individual, Business, or Enterprise)

### 1. Clone & configure

```bash
git clone https://github.com/garethcheyne/copilot-wingman.git
cd copilot-wingman
cp .env.example .env
```

Fill in the four secrets at the top of `.env` — `ENCRYPTION_KEY`, `BETTER_AUTH_SECRET`, `POSTGRES_PASSWORD` and `SETUP_TOKEN` — with a different random value each:

```bash
openssl rand -hex 32     # run once per secret
```

Everything else in `.env.example` already works for running Wingman on this machine at http://localhost:3000. To serve it from a domain, see [Reverse proxy setup](#reverse-proxy-setup).

### 2. Start everything

```bash
docker compose up -d
```

### 3. Complete setup

Open [http://localhost:3000](http://localhost:3000) and follow the guided setup:

1. **Create account** — enter the `SETUP_TOKEN` from `.env`, then your email address and a password (12+ characters)
2. **Set up two-factor** — scan the QR code with an authenticator app and save the backup codes. This is mandatory: nothing else works until it's done, and every later sign-in asks for a code
3. **Connect GitHub** — authenticate via GitHub Device OAuth flow
4. **Start chatting** — you're ready to go

### Sign-in and security

The web UI signs in with [Better Auth](https://www.better-auth.com): email and password, then an authenticator-app code or a single-use backup code. The session is an HttpOnly, SameSite=Strict cookie set by the proxy; sessions end after 12 hours idle or 7 days at most. Sign-up, password reset by email and every other Better Auth endpoint the UI doesn't use answer 404.

API keys are separate from sign-in. Each key can be limited to models, a rate, an expiry date, and the IP addresses and browser origins it may be used from (Admin → API Keys). A key used from anywhere else gets a plain 401.

Upgrading from a version before Better Auth keeps existing accounts and their passwords; the first sign-in after the upgrade goes straight to two-factor set-up.

## Part of the Copilot Wingman Family

This project is part of the **Copilot Wingman** family — a suite of tools that extend GitHub Copilot beyond the editor.

| Project | Description |
|---------|-------------|
| **Copilot Wingman** (this repo) | Self-hosted AI proxy & chat UI powered by your GitHub Copilot subscription |
| [Copilot Wingman Project Tracking](https://github.com/garethcheyne/copilot-wingman-project-tracking) | VS Code extension for per-user, per-project AI token usage tracking and cost attribution |

## Upgrading

To upgrade an existing deployment, run the bundled script from the repo root:

```bash
./upgradeWingman.sh
```

It performs a safe, data-preserving upgrade:

1. **Force-syncs** the working tree to `origin/<current-branch>` (`git fetch` + `reset --hard` + `clean -fd`). Your `.env` and `.env.local` are explicitly preserved — production servers should never carry local edits.
2. **Backs up Postgres** to `./backups/wingman-YYYYmmdd-HHMMSS.sql.gz` via `pg_dump` running inside the live container. The upgrade aborts if the backup fails.
3. **Rebuilds only the app containers** (`web` + `proxy`) with `--pull` and `OS_PATCHES=<today>`, so each upgrade picks up the latest Alpine security patches. The postgres volume is never removed or `down -v`'d (the container is only recreated when its pinned image changes). The retired `wingman-redis` container is removed; its volume is left for you to delete.
4. **Applies migrations additively** through `proxy/scripts/migrate.mjs`. All statements use `IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS`, so they're safe to re-run on every upgrade.
5. **Health-checks** the proxy from inside its container (`/health` only answers loopback callers or a valid API key) and prints the running version from `/app/VERSION`.

Flags:

| Flag | Purpose |
|---|---|
| `--no-pull` | Skip the git sync (use code that's already checked out) |
| `--no-backup` | Skip the database dump (not recommended) |
| `--skip-build` | Restart containers without rebuilding images |

## Reverse Proxy Setup

If you're running Wingman behind a reverse proxy (nginx, Caddy, etc.) with HTTPS, set these in `.env`:

- `BETTER_AUTH_URL` — the public URL people sign in at (e.g. `https://wingman.yourdomain.com`)
- `NEXT_PUBLIC_PROXY_URL` — the public URL the browser uses to reach the proxy API
- `TRUSTED_PROXIES` — the reverse proxy's IP, so its `X-Real-IP` / `X-Forwarded-For` are believed (and nobody else's)
- `CORS_ORIGINS` — the public site origin (e.g. `https://wingman.yourdomain.com`); browser origins for API keys are set on each key
- `PUBLIC_URL` — the public base URL, used in `/openapi.json`
- `PROXY_BIND` / `WEB_BIND` — if the reverse proxy is on another machine, this host's LAN IP (the default `127.0.0.1` keeps the ports local)

```bash
# Example: nginx forwards /api/* to the proxy container
NEXT_PUBLIC_PROXY_URL=https://wingman.yourdomain.com

# Example: proxy on a subdomain
NEXT_PUBLIC_PROXY_URL=https://api.yourdomain.com
```

> **Important:** `NEXT_PUBLIC_PROXY_URL` is baked into the client-side JavaScript at build time. After changing it, rebuild the web container:
> ```bash
> docker compose up --build web -d
> ```

Example nginx config:

```nginx
server {
    listen 443 ssl;
    server_name wingman.yourdomain.com;

    # Web UI
    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Proxy API
    location /api/ {
        proxy_pass http://localhost:3200/api/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        chunked_transfer_encoding on;
        proxy_buffering off;       # required for streaming responses
    }
}
```

### Locking the ports down (reverse proxy on another machine)

Docker-published ports bypass `ufw`/`INPUT` rules. When `PROXY_BIND`/`WEB_BIND` are a LAN IP, restrict them to the reverse proxy with the bundled script (run as root on the Docker host; it uses the `DOCKER-USER` chain). Set `WINGMAN_FW_ALLOW` in `.env` to the reverse proxy's address; the ports default to `PROXY_PORT` and `WEB_PORT`.

```bash
sudo bash scripts/host-firewall.sh --dry-run     # show the rules
sudo bash scripts/host-firewall.sh               # apply
sudo bash scripts/host-firewall.sh --status      # or --remove
```

It is idempotent. Rules are lost on reboot unless persisted — see the script header (`netfilter-persistent save` or a systemd unit).

### Container hardening

`docker-compose.yml` runs `web` and `proxy` as the unprivileged `node` user (uid 1000) with a read-only root filesystem (tmpfs for `/tmp` and Next's cache), all Linux capabilities dropped, `no-new-privileges`, memory and PID limits, and rotated logs. Images are pinned (`node:24.24.0-alpine3.24`, `postgres:16.16-alpine3.24`), run `apk upgrade` at build, and ship without npm/corepack/pnpm. Postgres is only published on `127.0.0.1`, and `web` is on its own network with no route to the database.

## Local Development

Both apps read the same `.env` at the repo root, so set it up as in [Quick Start](#quick-start) first, and add `http://localhost:3410` (the web dev server) to `CORS_ORIGINS`. Requires Node 24 and pnpm (`corepack enable`).

```bash
docker compose up postgres -d     # the database, on 127.0.0.1:POSTGRES_PORT

cd proxy && pnpm install && pnpm dev    # API on port 3200, reloads on save
cd web && pnpm install && pnpm dev      # UI on http://localhost:3410
```

Tests: `pnpm test` in `proxy/`; `pnpm lint` and `pnpm build` in `web/`. To open the dev server from a phone, put this machine's LAN address in `DEV_ALLOWED_ORIGINS`.

## Environment Variables

| Variable | Description | Default |
|---|---|---|
| `WEB_PORT` / `PROXY_PORT` | Host ports for the web UI / proxy API | `3000` / `3200` |
| `WEB_BIND` / `PROXY_BIND` | Host address those ports are published on | `127.0.0.1` |
| `POSTGRES_PORT` | PostgreSQL host port (always `127.0.0.1`) | `5440` |
| `POSTGRES_PASSWORD` | Database password (required) | — |
| `ENCRYPTION_KEY` | 32-byte hex key for encrypting GitHub tokens at rest (required) | — |
| `SETUP_TOKEN` | Required (16+ chars) to create the first admin; blocks anyone else claiming a fresh install | — |
| `TRUSTED_PROXIES` | Comma-separated reverse-proxy IPs whose `X-Real-IP` / `X-Forwarded-For` are trusted | — |
| `CORS_ORIGINS` | Comma-separated web UI origins — the only browser origins that may use a session (`CORS_ORIGIN` still accepted); extra origins for browser API keys are set per key | `http://localhost:3000` |
| `PUBLIC_URL` | Public base URL advertised in `/openapi.json` | from `Host` |
| `COOKIE_SECURE` | HTTPS-only session cookies (browsers accept them on `http://localhost`); `false` only for plain http on another host name | `true` |
| `BETTER_AUTH_SECRET` | Better Auth signing secret, 32+ random chars (`openssl rand -hex 32`) (required) | — |
| `BETTER_AUTH_URL` | URL users sign in at, e.g. `https://wingman.yourdomain.com` (required) | `http://localhost:3000` |
| `DATA_RETENTION_DAYS` | Purge chat/usage data older than this | `120` |
| `OS_PATCHES` | Change to make the next build re-run `apk upgrade` (the upgrade script uses today's date) | `none` |
| `NEXT_PUBLIC_PROXY_URL` | Public URL the browser uses to reach the proxy API (build time) | `http://localhost:3200` |
| `RATE_LIMIT_MAX` | Requests per minute for a session or a key without its own limit | `30` |
| `MODEL_AUTO_REROUTE` / `MODEL_ALWAYS_LATEST` | Reroute retired models / resolve a family to its newest version | `true` / `true` |
| `MODEL_SYNC_INTERVAL_MS` | How often the model catalogue is refreshed | `300000` |
| `LLM_STATS_KEY` | Optional llm-stats.com key for benchmarks and pricing | — |
| `WINGMAN_FW_ALLOW` / `WINGMAN_FW_PORTS` | Allowed sources / ports for `scripts/host-firewall.sh` | — / `PROXY_PORT,WEB_PORT` |
| `DATABASE_URL` | Local dev only: a database other than the compose one | from `POSTGRES_PASSWORD` and `POSTGRES_PORT` |
| `DEV_ALLOWED_ORIGINS` | Local dev only: extra hosts the Next dev server accepts | — |

`.env.example` lists every variable with notes, including the ones used by the test scripts.

## CLI Tools

```bash
# Reset two-factor for one account (lost phone and backup codes); signs it out everywhere
docker compose exec proxy node scripts/reset-mfa.mjs you@example.com

# Reset all user accounts (re-triggers the setup wizard, which then needs SETUP_TOKEN)
docker compose exec proxy node scripts/reset-users.mjs
```

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 16, React 19, Tailwind CSS 4, Base UI |
| **Backend** | Express 5, TypeScript, Node 24 |
| **Database** | PostgreSQL 16 |
| **Auth** | Better Auth (two-factor), GitHub Device OAuth |
| **Markdown** | react-markdown, remark-gfm, rehype-highlight |
| **Container** | Docker Compose, Alpine images |
| **Package Manager** | pnpm 12 |

## Project Structure

```
copilot-wingman/
├── proxy/                 # Express API server
│   ├── src/
│   │   ├── routes/        # API endpoints (chat, auth, admin, health)
│   │   ├── services/      # Business logic (copilot client, OAuth, sessions)
│   │   ├── middleware/     # Auth & rate limiting
│   │   └── db/            # PostgreSQL client, schema & migrations
│   └── scripts/           # CLI utilities (migrate, reset-users)
├── web/                   # Next.js frontend
│   ├── app/               # App router pages
│   │   ├── (app)/         # Authenticated routes (chat, admin)
│   │   └── setup/         # First-run setup wizard
│   └── components/        # React components (chat, sidebar, markdown)
├── sdk/                   # Client SDKs (dev only, not published)
│   └── node/              # @wingman/sdk — TypeScript/Node SDK
├── scripts/               # host-firewall.sh + manual test utilities
├── tests/                 # Integration tests
├── docker-compose.yml
├── upgradeWingman.sh      # Safe production upgrade script
├── VERSION                # CalVer version (YYYY.MM.DD.HHmm)
├── SKILL.md              # Agent skill definition
├── .env.example
└── assets/
    └── wingman-ai.png
```

## What Wingman is not

Wingman is a **transport-layer traffic controller** for GitHub Copilot's model
catalog. It routes, authenticates, rate-limits, and logs. It does not — and
cannot — modify how the underlying models *decode*.

### Parallel tool calls

Wingman passes the upstream
`capabilities.supports.parallel_tool_calls` flag through to clients. Whether a
model emits *one* tool call per assistant turn or *several* in parallel is a
model-side behaviour decided inside the decoder.

At the time of writing:

| Model (via Copilot)   | Parallel tool calls   | Effect for tool-using agents |
| --------------------- | --------------------- | ---------------------------- |
| `gpt-4o`              | ✅                     | Multiple tool calls per turn |
| `claude-sonnet-4.x`   | ✅ (via normalisation) | Multiple tool calls per turn |
| `gemini-2.x`          | ✅                     | Multiple tool calls per turn |

**Note on Claude:** GitHub Copilot's `/chat/completions` endpoint leaks
Anthropic's native multi-content-block shape upstream — instead of returning the
OpenAI-standard `choices[0].message.tool_calls: [a, b, c]`, it returns several
sibling `choices[]` (one prose, three tool calls) with no `index`. An
OpenAI-compatible client would inspect `choices[0]` only and conclude "no tool
calls", even though `finish_reason` was `tool_calls`. Wingman now collapses
this in `normalizeChatCompletion()` (`proxy/src/services/copilot-client.ts`):
indexless multi-choice responses become a single OpenAI-shape choice with all
`tool_calls[]` merged and any prose / reasoning concatenated. Standard
responses (`n > 1` requests with distinct indices) pass through untouched.

Confirmed end-to-end: `claude-sonnet-4.6` returned three `get_weather` calls in
a single assistant turn; we executed them locally, fed the results back, and
Claude composed a final answer using all three.

**What Wingman still won't do:** *fabricate* parallel tool calls when the
upstream model genuinely emits one at a time. Normalising Copilot's malformed
multi-choice envelope is shape-preserving; inventing tool-call IDs the model
never authorised would be a correctness hazard. Different thing entirely.

### GitHub Copilot quota

Every Wingman call consumes against the *GitHub user's* quota whose OAuth token
backs the active `gh_connection`. Premium models (Claude, GPT-4o, o1, etc.) burn
your monthly **premium-request** allowance; the base model (currently GPT-4.1)
is unlimited on Business / Enterprise plans.

If you run Wingman against your personal Copilot account, expect heavy Wingman
traffic to compete with your day-to-day VS Code Copilot usage. Mitigations:

- **Use a service-account GitHub user** for Wingman's OAuth connection — its
  own seat, its own quota pool.
- **Route non-premium workloads** (classification, summarisation) to the base
  model — quality dip is small, premium quota is preserved.
- **Multi-connection rotation** — add several `gh_connections` rows; Wingman
  can round-robin (roadmap item, not in v0.2).

## Acknowledgements

A heartfelt thank-you to **[Anthropic](https://www.anthropic.com)** — parts of
Wingman's API client, streaming helpers, and SSE plumbing were modeled on (and
in places adapted directly from) the open-source
[Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript).
That SDK saved this project weeks of work. Open source like this is what makes
side projects like Wingman possible.

We're also indebted to **[GitHub Copilot](https://github.com/features/copilot)**
— not just as the model backend Wingman proxies, but as the pair-programmer
that wrote most of this codebase. *Built for Copilot. Built with Copilot.*

## Contributors

<table>
  <tr>
    <td align="center" valign="top" width="220">
      <a href="https://github.com/garethcheyne">
        <img src="https://github.com/garethcheyne.png" width="88" height="88" alt="@garethcheyne" />
        <br />
        <strong>Gareth Cheyne</strong>
      </a>
      <br />
      <sub>Creator &middot; Maintainer</sub>
    </td>
    <td align="center" valign="top" width="220">
      <a href="https://github.com/features/copilot">
        <img src="https://raw.githubusercontent.com/github/explore/main/topics/github-copilot/github-copilot.png" width="88" height="88" alt="GitHub Copilot" />
        <br />
        <strong>GitHub Copilot</strong>
      </a>
      <br />
      <sub>Pair programmer &middot; Co-author of nearly every commit</sub>
    </td>
  </tr>
</table>

> Copilot's commits are attributed via the `Co-authored-by: GitHub Copilot`
> trailer on every commit it helped write.

## License

MIT

---

<p align="center">
  <em>No LLMs were harmed in the making of this project &mdash; just immense token abuse.</em>
</p>
