# syntax=docker/dockerfile:1
# DEVELOPMENT ONLY image for deploy/docker-compose.dev.yml (frontend Vite dev server, backend `tsx watch`,
# one-shot `prisma migrate deploy`). Never deploy it. Build context: repository root.
#
# Sources are copied once here; afterwards `docker compose watch` (or `up --watch`) syncs edits into the
# running containers and Vite HMR / `tsx watch` reload them. A package.json or lockfile change rebuilds this image.
# Runs as root on purpose so files synced by Compose Watch are always writable.
FROM node:24-alpine AS dev
ENV PNPM_HOME=/pnpm \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    NODE_ENV=development
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY frontend/package.json ./frontend/
COPY backend/package.json ./backend/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

COPY shared ./shared
COPY frontend ./frontend
COPY backend ./backend
# Generate the Prisma client into the image (git-ignored backend/src/generated is excluded from the context).
RUN pnpm --filter @utilix/backend db:generate
