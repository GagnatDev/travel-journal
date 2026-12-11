FROM node:24.24.0-slim AS builder

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/client/package.json packages/client/
COPY packages/server/package.json packages/server/

RUN pnpm install --frozen-lockfile

COPY packages/ packages/
COPY tsconfig.base.json ./

# Vite embeds VITE_* at build time; pass via: docker build --build-arg VITE_MAPBOX_TOKEN=...
ARG VITE_MAPBOX_TOKEN
ENV VITE_MAPBOX_TOKEN=$VITE_MAPBOX_TOKEN

# Git commit hash → app version (the build image has no .git, so pass it in).
ARG VITE_GIT_SHA
ENV VITE_GIT_SHA=$VITE_GIT_SHA

RUN pnpm --filter @travel-journal/shared build
RUN pnpm --filter @travel-journal/server build
RUN pnpm --filter @travel-journal/client build
# Fail the image build if React dev code or the debug Workbox SW leaked in (#166).
RUN pnpm --filter @travel-journal/client check:prod-bundle

FROM node:24.24.0-slim AS runtime

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/client/package.json packages/client/
COPY packages/server/package.json packages/server/

# Client package.json is required so the lockfile importers match. Filter so
# the runtime image only installs server + workspace dependencies (shared).
RUN pnpm install --frozen-lockfile --prod --filter @travel-journal/server...

COPY --from=builder /app/packages/shared/dist packages/shared/dist
COPY --from=builder /app/packages/server/dist packages/server/dist
COPY --from=builder /app/packages/server/assets packages/server/assets
COPY --from=builder /app/packages/client/dist packages/server/dist/public

EXPOSE 8084

# Run as the image's unprivileged `node` user (homectl convention). The server only
# reads from disk; uploads and PDFs go to object storage.
USER node

# Exec form: node is PID 1 and receives SIGTERM directly (graceful shutdown).
CMD ["node", "packages/server/dist/index.js"]
