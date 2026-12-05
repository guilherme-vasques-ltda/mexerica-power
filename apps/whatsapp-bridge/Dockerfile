# syntax=docker/dockerfile:1.7
# SPDX-License-Identifier: GPL-3.0-only
# Mexerica WhatsApp bridge: its own image and process, separate from the server (Apache-2.0).
# Build from the repository root: docker build -f apps/whatsapp-bridge/Dockerfile .

FROM oven/bun:1.4.3-alpine AS deps
WORKDIR /app
COPY apps/whatsapp-bridge/package.json apps/whatsapp-bridge/bun.lock apps/whatsapp-bridge/bunfig.toml ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:1.4.3-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    MEXERICA_WHATSAPP_BRIDGE_LISTEN=unix:/run/mexerica-whatsapp/bridge.sock
COPY --from=deps /app/node_modules ./node_modules
COPY apps/whatsapp-bridge/package.json apps/whatsapp-bridge/LICENSE apps/whatsapp-bridge/README.md ./
COPY apps/whatsapp-bridge/src ./src
RUN rm -f src/*.test.ts && mkdir -p /run/mexerica-whatsapp && chown bun:bun /run/mexerica-whatsapp && chmod 700 /run/mexerica-whatsapp
USER bun
VOLUME ["/run/mexerica-whatsapp"]
CMD ["bun", "run", "src/index.ts"]
