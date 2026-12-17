# syntax=docker/dockerfile:1
# Build context: repository root (the backend depends on shared/ via the pnpm workspace).
#
# Targets (one codebase, three images):
#   docker build -f backend/Dockerfile --target runner  -t tools-backend .   # HTTP API   (dist/server.js, Alpine)
#   docker build -f backend/Dockerfile --target worker  -t tools-worker  .   # yt-dlp/ffmpeg worker (dist/worker.js, Debian slim)
#   docker build -f backend/Dockerfile --target migrate -t tools-migrate .   # one-shot `prisma migrate deploy`
#   docker build -f backend/Dockerfile --target browser -t tools-browser .   # isolated headless Chromium for link screenshots (Batch 4.9)
# Building without --target produces the API image (`runner` is the last stage).

# Pinned media toolchain. Update strategy: bump, rebuild, run the smoke checks in docs/design/deployment.md §8.
ARG YTDLP_VERSION=2026.10.26
ARG DENO_VERSION=2.9.6

# ---------------------------------------------------------------------------
# Stage 1: compile TypeScript + @rhea/shared + generated Prisma client into dist/
# ---------------------------------------------------------------------------
FROM node:24-alpine AS builder
ENV PNPM_HOME=/pnpm \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY backend/package.json ./backend/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@rhea/backend..."

COPY shared ./shared
COPY backend ./backend
# `build` runs `prisma generate` first (the generated client is git-ignored).
RUN pnpm --filter @rhea/backend build

# ---------------------------------------------------------------------------
# Stage 2: install production-only runtime dependencies (no devDependencies).
# All runtime deps are pure JS (Prisma 7 has no native query engine), so this
# node_modules works on both the Alpine API and the Debian worker images.
# ---------------------------------------------------------------------------
FROM node:24-alpine AS prod-deps
ENV PNPM_HOME=/pnpm \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY shared/package.json ./shared/
COPY backend/package.json ./backend/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --prod --frozen-lockfile --filter "@rhea/backend..."

# ---------------------------------------------------------------------------
# Stage 3: one-shot migration runner (has the Prisma CLI from the builder stage)
# ---------------------------------------------------------------------------
FROM builder AS migrate
WORKDIR /app/backend
# Fetch the schema engine at build time so the container needs no download at runtime.
RUN pnpm exec prisma --version
RUN chown -R node:node /app
USER node
# Skips cleanly when DATABASE_URL is not configured yet, so the default deploy still starts.
CMD ["sh", "-c", "if [ -z \"$DATABASE_URL\" ]; then echo 'DATABASE_URL not set; skipping migrations.'; exit 0; fi; exec ./node_modules/.bin/prisma migrate deploy"]

# ---------------------------------------------------------------------------
# Stage 4: media worker runtime — Debian slim (glibc) so the official Deno binary,
# distro ffmpeg and a pinned pip yt-dlp work without compatibility layers.
# ---------------------------------------------------------------------------
FROM denoland/deno:bin-${DENO_VERSION} AS deno-bin

# Shared by the production `worker` and the dev `worker-dev` images (one place pins the media toolchain).
FROM node:24-trixie-slim AS media-tools
ARG YTDLP_VERSION
ENV HOME=/tmp \
    DENO_DIR=/tmp/deno \
    XDG_CACHE_HOME=/tmp/cache \
    MEDIA_DOWNLOADER_YTDLP_PATH=/opt/yt-dlp/bin/yt-dlp \
    MEDIA_DOWNLOADER_FFMPEG_PATH=/usr/bin/ffmpeg \
    MEDIA_DOWNLOADER_DENO_PATH=/usr/local/bin/deno \
    MEDIA_DOWNLOADER_STORAGE_PATH=/data/tmp/media-downloader

# yt-dlp[default] includes yt-dlp-ejs (YouTube JS challenge solver run by Deno); [curl-cffi] adds
# browser TLS impersonation that some extractors require (e.g. Vimeo, Cloudflare-fronted sites).
# curl_cffi honours --proxy, so the SSRF egress proxy still sees every connection.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates ffmpeg python3 python3-venv \
 && python3 -m venv /opt/yt-dlp \
 && /opt/yt-dlp/bin/pip install --no-cache-dir "yt-dlp[default,curl-cffi]==${YTDLP_VERSION}" \
 && /opt/yt-dlp/bin/yt-dlp --version \
 && /opt/yt-dlp/bin/yt-dlp --ignore-config --list-impersonate-targets | grep -qi chrome \
 && apt-get purge -y python3-venv \
 && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/* /root/.cache

COPY --from=deno-bin /deno /usr/local/bin/deno

FROM media-tools AS worker
ENV NODE_ENV=production \
    LOG_LEVEL=info
WORKDIR /app
RUN mkdir -p /data/tmp/media-downloader && chown -R node:node /data /app

COPY --from=prod-deps --chown=node:node /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/shared ./shared
COPY --from=prod-deps --chown=node:node /app/backend/package.json ./backend/package.json
COPY --from=prod-deps --chown=node:node /app/backend/node_modules ./backend/node_modules
COPY --from=builder --chown=node:node /app/backend/dist ./backend/dist

WORKDIR /app/backend
USER node
CMD ["node", "dist/worker.js"]

# ---------------------------------------------------------------------------
# Dev only (deploy/docker-compose.dev.yml): media toolchain + full backend deps (tsx, prisma CLI).
# Sources are copied once and then kept in sync by `docker compose watch`; `tsx watch` reloads.
# Runs as root so files synced by Compose Watch are always writable/readable.
# ---------------------------------------------------------------------------
FROM media-tools AS worker-dev
ENV PNPM_HOME=/pnpm \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    NODE_ENV=development
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY backend/package.json ./backend/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@rhea/backend..."
COPY shared ./shared
COPY backend ./backend
RUN mkdir -p /data/tmp/media-downloader
WORKDIR /app/backend
RUN pnpm db:generate
# Regenerate on start so a synced prisma/ change (sync+restart) is picked up.
CMD ["sh", "-c", "pnpm db:generate && exec pnpm dev:worker"]

# ---------------------------------------------------------------------------
# Isolated headless browser for short-link screenshots (Batch 4.9, D55, docs/plans/batch-4.9-design.md §3).
# Runs untrusted pages, so it holds NOTHING of ours: no repo code beyond the bundled agent, no .env, no Prisma,
# no database or Redis client. Debian's own chromium package (security fixes arrive with each rebuild: rebuild at
# least monthly, docs/design/workflow.md) driven by one pinned playwright-core through the agent.
# Compose runs it non-root, read-only, with no new privileges, on an internal-only network (deploy/docker-compose.yml).
# ---------------------------------------------------------------------------
FROM node:24-trixie-slim AS browser
# Keep in step with the playwright-core devDependency in backend/package.json (types and tests).
ARG PLAYWRIGHT_CORE_VERSION=1.66.0
ENV HOME=/tmp \
    NODE_ENV=production \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    BROWSER_EXECUTABLE=/usr/bin/chromium \
    BROWSER_PORT=3001
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-dejavu-core fonts-noto-color-emoji fonts-wqy-microhei \
 && rm -rf /var/lib/apt/lists/* \
 && chromium --version
# Managed policy: downloads, pop-ups, permissions and non-web schemes are refused inside the browser itself.
COPY backend/browser/policy.json /etc/chromium/policies/managed/rhea.json
WORKDIR /opt/agent
RUN printf '{"type":"module","private":true}' > package.json \
 && npm install --omit=dev --no-audit --no-fund --ignore-scripts "playwright-core@${PLAYWRIGHT_CORE_VERSION}" \
 && rm -rf /root/.npm
COPY --from=builder /app/backend/dist/browser-agent.js ./agent.js
USER node
EXPOSE 3001
CMD ["node", "agent.js"]

# ---------------------------------------------------------------------------
# Stage 5 (default): minimal non-root Node.js API runtime (no media binaries)
# ---------------------------------------------------------------------------
FROM node:24-alpine AS runner
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    LOG_LEVEL=info
WORKDIR /app

# Shared scratch/storage mount point owned by the non-root `node` user (uid 1000 in both images).
RUN mkdir -p /data/tmp/media-downloader && chown -R node:node /data /app

COPY --from=prod-deps --chown=node:node /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/shared ./shared
COPY --from=prod-deps --chown=node:node /app/backend/package.json ./backend/package.json
COPY --from=prod-deps --chown=node:node /app/backend/node_modules ./backend/node_modules
COPY --from=builder --chown=node:node /app/backend/dist ./backend/dist

WORKDIR /app/backend
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
