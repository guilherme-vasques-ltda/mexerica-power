---
type: subsystem
title: Backend bootstrap, configuration and observability
description: How the Mexerica backend starts (telemetry first, Mongo, indexes, migrations, background loops, Bun.serve), how its middleware stack is ordered, the single-source rule for environment variables, structured logging and OpenTelemetry, and the staged graceful shutdown.
tags: [backend, bootstrap, config, observability, shutdown]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-16T19:42:30.984Z
sources:
  - id: openwiki-source-abab49dcfffc7cb473b7eecf
    resource: repo://apps/backend/src/config.env-sync.test.ts
  - id: openwiki-source-9cbadc6dcb63392414974201
    resource: repo://apps/backend/src/config.ts
  - id: openwiki-source-8967cf5e30c1ae35dbff56b4
    resource: repo://apps/backend/src/config/env.ts
  - id: openwiki-source-db55fb884fc416664bb28299
    resource: repo://apps/backend/src/index-app.ts
  - id: openwiki-source-fe78cb452e07938502fa7292
    resource: repo://apps/backend/src/index.shutdown-wiring.test.ts
  - id: openwiki-source-1fa4602663db959a192daa33
    resource: repo://apps/backend/src/index.ts
  - id: openwiki-source-94da84eb13ab09dae8b6189c
    resource: repo://apps/backend/src/lib/observability.ts
  - id: openwiki-source-483f1fdb5eec3bdf4ffdb0e2
    resource: repo://apps/backend/src/mexerica/berga/autopilot-scheduler.test.ts
  - id: openwiki-source-ee48bcaed514c4e662fdb651
    resource: repo://apps/backend/src/mexerica/berga/autopilot-scheduler.ts
  - id: openwiki-source-b996bb5ea171beebcaad9c29
    resource: repo://apps/backend/src/otel/bootstrap.ts
  - id: openwiki-source-66fce167a9ef3f9920f30ca1
    resource: repo://apps/backend/src/routes/health.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Backend bootstrap, configuration and observability

The backend (`apps/backend`) is a Bun process serving one Hono app. Its entry
point is `src/index.ts`; the app itself is assembled in `src/index-app.ts`.

## Startup sequence

`src/index.ts` runs top to bottom with top-level `await`:

1. **Telemetry first.** `src/otel/bootstrap.ts` is the very first import. Its
   top-level await completes `setupTelemetry()` before any other module is
   evaluated, so the `fetch` patch lands before the AWS, GCP and AI SDKs capture
   a reference to the unpatched global, and no module caches a metric instrument
   from the no-op meter.
2. A dev-launcher watchdog makes the process exit if the `bun run dev` launcher
   that started it dies.
3. Fail fast on malformed signing keys (`validateAwsOidcConfig`), then connect
   Mongo and load the internal (conversation-token) keys in parallel.
4. Assert the memory-provider registry invariants, so a bad provider setting
   fails the deploy instead of a turn.
5. **Build indexes before listening** (`setupIndexes`): several are unique, and
   serving earlier would let duplicates in on a fresh database. Conflicting
   index specs are tolerated per group (see
   [Data model](data-model-and-persistence.md#indexes)).
6. Idempotent one-time migrations (legacy Aliyun/Tencent bindings, open plans,
   stranded Bot chats, personal token expiry).
7. Install the queued-turn starter and runtime wake hooks, then start background
   loops: dashboard refresh, trigger scheduler, journal sealer, conversation
   auto-archive, memory retention roll-up, stuck-turn probe, reminder sweeper,
   run stall sweeper, bot-import cleanup, free-Box and
   Box-update sweeps, webhook delivery, runtime hand-off adoption and the
   Discord gateway.
8. `Bun.serve` on `config.port` with a 120 s idle timeout (Bun's 10 s default
   would drop legitimately slow requests), optional dev TLS, and an optional
   second plain-HTTP listener for development.

The [Berga scheduler](../architecture/system-overview.md#berga-stalled-tasks)
counts only actual diagnostic checks against the local day's allowance.
Skipped checks do not consume it. A timed-out batch retains its exclusive
claim until it drains; shutdown prevents new claims.

## Request pipeline

`src/index-app.ts` mounts the external Bot bridge separately before
registering the standard middleware in this order:

1. `trimTrailingSlash`
2. **compression** — outermost, so OpenTelemetry records the uncompressed
   response size before compression drops `Content-Length`;
3. `requestId`, then **OpenTelemetry** (`otelHono`) right after it so the span
   carries the request id and covers the whole pipeline;
4. request logging;
5. **CORS** (`origin: *`, the `X-Atlas-*` headers clients send);
6. PostHog `api_request` analytics, after CORS so preflights can be skipped;
7. **JSON ETag** — innermost, so logs, spans and analytics see the `304` that is
   actually sent, while still hashing the uncompressed body.

Then routes are mounted (see [System overview](../architecture/system-overview.md)),
`/openapi.json` serves the generated OpenAPI document, and `notFoundHandler` /
`errorHandler` (`lib/errors.ts`) turn `AppError`s into `{code, message}` JSON.
Unknown routes get a distinct code that clients keep off screen (version skew).
Because Cloudflare replaces origin 502/504 pages, the backend answers its own
upstream failures with 503, which stays a retryable 5xx.

Health endpoints are `/health`, `/health/db`, `/health/redis` and
`/health/ready`; readiness turns `503` during shutdown so the load balancer
drains the pod.

## Configuration rule

`src/config.ts` composes the single `config` object from section modules under
`src/config/` (`core`, `platform`, `messaging`, `byos-cloud`,
`byos-integrations`, `otel`, `storage`, `agent`, `claude-code-preview`,
`dashboards`, `box`, `voice`, `meetings`). The README and
`config.env-sync.test.ts` enforce:

- Env vars are read **only** through the helpers in `src/config/env.ts`
  (`required`, `optional`, `optionalList`, `boundedInt`, `boundedFloat`, `bool`),
  in the section that owns the feature. No other file under `src/` or `scripts/`
  may touch `process.env` or `Bun.env` (tests and an explicit bypass allow-list
  excepted).
- Adding, removing or renaming a variable updates `apps/backend/.env.example` in
  the same change; platform-injected variables (`HOSTNAME`, `GIT_SHA`, …) are
  listed in the test's infra allow-list instead.

Commonly needed variables include `MONGODB_URI`, `NUPHOS_JWT_SECRET`, the
`ATLAS_REDIS_*` Sentinel settings, `NUPHOS_FILE_TRANSFER_*` storage settings,
`ATLAS_SKILLS_*` and the BYOK encryption keys. See
[Self-hosting](../operations/self-hosting-deployment.md) for a minimal set.

## Logging and telemetry

- `logEvent(level, event, properties)` and `logError` (`lib/observability.ts`)
  write one JSON line per event (`ts`, `level`, `event`, sanitized properties)
  to stdout/stderr and record a telemetry event. Event names are dotted
  (`backend.mongodb.connected`, `agent.chat.start`, …).
- OpenTelemetry (`src/otel/`) instruments Hono, MongoDB (command monitoring only
  when OTel is enabled) and outbound fetch, exporting over OTLP.
- PostHog receives product analytics and API request events.
- Event-loop stalls and unhandled rejections are logged with request context.

## Graceful shutdown

On `SIGINT`/`SIGTERM`, `shutdown()` runs a staged drain sized by a shutdown
budget derived from the pod's termination grace period (it logs an error at boot
if the grace period cannot even fit the fixed HTTP drain):

1. mark shutting down (readiness → 503), stop schedulers and sweepers, and wait
   the load-balancer grace so the pod is deregistered;
2. drain in-flight agent SSE runs, force-pausing turns that outlive the deadline;
3. publish **runtime hand-offs** so a ready replica adopts turns that keep
   running;
4. close device tunnels so computers reconnect to another replica, then drain
   HTTP;
5. flush busy-guard releases and trace writes before Redis closes;
6. flush PostHog and OpenTelemetry exporters;
7. let transcript writes land, close Redis and Mongo, and exit.
