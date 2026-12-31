# syntax=docker/dockerfile:1.7

# --- deps: install production deps using the lockfile ----------------------
FROM oven/bun:1.4.5-alpine AS deps
WORKDIR /app
COPY apps/backend/package.json apps/backend/bun.lock ./
COPY packages/chat-ui /packages/chat-ui
COPY packages/plugin-sdk /packages/plugin-sdk
RUN bun install --frozen-lockfile --production

# --- runtime: copy deps + source, run with bun -----------------------------
FROM oven/bun:1.4.5-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000

COPY --from=deps /app/node_modules ./node_modules
COPY apps/backend/package.json ./package.json
COPY apps/backend/tsconfig.json ./tsconfig.json
COPY apps/backend/src ./src
COPY packages/skyberga/src /packages/skyberga/src
COPY packages/redaction/src /packages/redaction/src
COPY packages/comment-anchor/src /packages/comment-anchor/src
COPY packages/context-budget/src /packages/context-budget/src
COPY packages/file-changes/src /packages/file-changes/src
COPY packages/model-policy/src /packages/model-policy/src
COPY packages/notice-rule/src /packages/notice-rule/src
COPY packages/page-export/src /packages/page-export/src
COPY packages/personal-areas/src /packages/personal-areas/src
COPY apps/backend/scripts ./scripts
COPY --chmod=0755 apps/backend/bin/mexerica-admin /usr/local/bin/mexerica-admin
COPY --chmod=0755 apps/backend/bin/nuphos-admin /usr/local/bin/nuphos-admin

# Drop privileges. The oven/bun image ships with the `bun` user (uid 1000).
USER bun
RUN --network=none bun -e 'await import("@mexerica/chat-ui"); await import("@mexerica/chat-ui/schema"); await import("@mexerica/plugin-sdk")'

EXPOSE 3000
CMD ["bun", "run", "src/index.ts"]
