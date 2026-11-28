# syntax=docker/dockerfile:1
# Build context: repository root (the frontend depends on shared/ via the pnpm workspace).
#   docker build -f frontend/Dockerfile -t tools-gateway .
#
# The Nginx server config is infrastructure and lives in deploy/nginx.conf; it is
# mounted read-only by deploy/docker-compose.yml (it also gains the /api/ proxy in
# Phase 4). The image itself contains only the static build.

# ---------------------------------------------------------------------------
# Stage 1: build the static SPA
# ---------------------------------------------------------------------------
FROM node:24-alpine AS builder
ENV PNPM_HOME=/pnpm \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH="$PNPM_HOME:$PATH"
# pnpm version comes from the "packageManager" field in the root package.json.
RUN corepack enable
WORKDIR /app

# Copy manifests first so dependency installs are cached across source changes.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY frontend/package.json ./frontend/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@utilix/frontend..."

COPY shared ./shared
COPY frontend ./frontend
RUN pnpm --filter @utilix/frontend build

# ---------------------------------------------------------------------------
# Stage 2: serve the static bundle with Nginx (~10 MB RAM)
# ---------------------------------------------------------------------------
FROM nginx:stable-alpine AS runner
COPY --from=builder /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
