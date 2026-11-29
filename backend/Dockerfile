# syntax=docker/dockerfile:1
# Build context: repository root (the backend depends on shared/ via the pnpm workspace).
#   docker build -f backend/Dockerfile -t tools-backend .

# ---------------------------------------------------------------------------
# Stage 1: compile TypeScript + @utilix/shared into backend/dist/server.js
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
    pnpm install --frozen-lockfile --filter "@utilix/backend..."

COPY shared ./shared
COPY backend ./backend
RUN pnpm --filter @utilix/backend build

# ---------------------------------------------------------------------------
# Stage 2: install production-only runtime dependencies (no devDependencies)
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
    pnpm install --prod --frozen-lockfile --filter "@utilix/backend..."

# ---------------------------------------------------------------------------
# Stage 3: minimal non-root Node.js runtime
# ---------------------------------------------------------------------------
FROM node:24-alpine AS runner
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    LOG_LEVEL=info
WORKDIR /app

# Ephemeral upload/scratch mount point owned by non-root `node` user.
RUN mkdir -p /data/tmp && chown -R node:node /data /app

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
