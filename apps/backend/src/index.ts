// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the shutdown sequence stays in one place */
// Keep this bare import first so telemetry patches fetch and installs the meter
// before any SDK or route captures them. Sorting a named import can break that order.
import '@/otel/bootstrap'

import { config } from '@/config'
import { app, startMexericaJobs, stopMexericaJobs, websocket } from '@/index-app'
import { startBotImportCleanup } from '@/lib/agent/bot-import/cleanup'
import { wakeOnRuntime } from '@/lib/agent/channel-missed-posts'
import {
  conversationAutoArchive,
  restoreStrandedBotChats,
} from '@/lib/agent/conversation-auto-archive'
import { startDecisionExpirySweep } from '@/lib/agent/decision-expiry'
import { startFreeBoxSweep } from '@/lib/agent/devices/box-free-sweep'
import { startBoxUpdateSweep } from '@/lib/agent/devices/box-update-sweep'
import { closeTunnelsForRestart } from '@/lib/agent/devices/local-runtime/holder'
import { assertRegistryInvariants } from '@/lib/agent/memory-slots'
import {
  initMemoryRetentionRollup,
  shutdownMemoryRetentionRollup,
} from '@/lib/agent/memory-slots/attribution-store'
import { cancelOpenAgentPlans } from '@/lib/agent/plans'
import { drainAgentProducers, stopHttpWithDeadline } from '@/lib/agent/producer-drain'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { startReminderSweeper } from '@/lib/agent/reminder-delivery'
import { flushGuardWrites } from '@/lib/agent/run-store'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { initStuckTurnProbe, shutdownStuckTurnProbe } from '@/lib/agent/stuck-turn-probe'
import { flushTraceWrites, setupTraceIndexes } from '@/lib/agent/trace-store/store'
import { initTriggerScheduler } from '@/lib/agent/trigger-scheduler'
import { quiesceAgentWorkers, closeAgentWorkerQueues } from '@/lib/agent/worker-shutdown'
import { validateAwsOidcConfig } from '@/lib/byos/aws-oidc'
import { installRuntimeWake } from '@/lib/claude-code-preview/agent-chat-registry'
import {
  publishRuntimeHandoffs,
  startRuntimeHandoffAdoption,
} from '@/lib/claude-code-preview/runtime-handoff'
import { recoverDashboardPanelExecutions } from '@/lib/dashboards/exec-service'
import { dashboardRefreshScheduler } from '@/lib/dashboards/refresh-schedule'
import { connectDb, closeDb } from '@/lib/db'
import { watchDevLauncher } from '@/lib/dev-launcher-watchdog'
import { devTlsOptions } from '@/lib/dev-tls'
import { initDiscordGateway, shutdownDiscordGateway } from '@/lib/discord/gateway'
import { startEventLoopStallLog } from '@/lib/event-loop-stall'
import { backfillPersonalTokenExpiry } from '@/lib/identity/cli-tokens'
import { initInternalTokens } from '@/lib/internal-token'
import { initJournalSealer, shutdownJournalSealer } from '@/lib/journal/seal-scheduler'
import { runLegacyBindingMigrations } from '@/lib/legacy-binding-migrations'
import { markLeaving, markShuttingDown } from '@/lib/lifecycle'
import { logError, logEvent } from '@/lib/observability'
import { shutdownPostHog } from '@/lib/posthog'
import { startLiveActivityIdleSweep } from '@/lib/push/live-activity-sweep'
import { closeRedis } from '@/lib/redis'
import { startHealthTelemetry } from '@/lib/telemetry/report'
import { startWebhookDelivery } from '@/lib/webhooks/deliver'
import { startWhatsAppPoller } from '@/lib/whatsapp/poller'
import { endCallsForRestart } from '@/mexerica/calm-shutdown/calls'
import { closeStreamsForRestart } from '@/mexerica/calm-shutdown/streams'
import { startGestaoServer } from '@/mexerica/gestao/server'
import { startMemoryReview, stopMemoryReview } from '@/mexerica/memory-control/scheduler'
import { localEncoder, closeLocalEncoder } from '@/mexerica/memory-hybrid/encoder'
import { reportEncoderFailures } from '@/mexerica/memory-hybrid/health'
import { UPSTREAM_WHATSAPP_ENABLED } from '@/mexerica/upstream-whatsapp'
import { setupIndexes } from '@/models'
import { beginVaultChoices } from '@/mexerica/projects/vault/store'
import { drainInFlightAgentRuns, startAgentRunStallSweeper } from '@/routes/agent'

// A killed terminal/launcher cannot run its normal process-group teardown.
// Before startup completes SIGTERM exits directly; afterward it drains below
// and stops reconciliation immediately, before the potentially long drain.
watchDevLauncher(config.devLauncherPid, () => {
  logEvent('warn', 'backend.dev_launcher.exited')
  process.kill(process.pid, 'SIGTERM')
})

// Fail fast on a malformed signing key; load the conversation-token key first.
validateAwsOidcConfig()

await Promise.all([connectDb(), initInternalTokens()])
await setupTraceIndexes().catch((error: unknown) => {
  logError('agent.trace.indexes_failed', error)
})
logEvent('info', 'backend.mongodb.connected')
// Memory provider registry boot gate: a malformed provider bundle or a
// MEMORY_PROVIDER default naming an unregistered/external provider fails the
// deploy here, never a turn (SPI spec §a; A1 external-as-default rejection).
assertRegistryInvariants()
// Build indexes before listening (groups run in parallel). Several carry UNIQUE indexes
// (identity, email-otp, invitations, slack/lark, …), and serving before they exist would let
// duplicate records in on a fresh deploy. Index-spec conflicts (Mongo 85/86) are tolerated per
// group (see tolerateIndexConflict), and repeated data under a unique index only warns
// (mexerica/unique-indexes); anything else fails the boot.
await setupIndexes()
logEvent('info', 'backend.mongodb.indexes_ready')
await recoverDashboardPanelExecutions()

await runLegacyBindingMigrations()
// Before serving: until it ends, no Vault item passes in a project (MEP-2945).
await beginVaultChoices().catch((error: unknown) => {
  logError('mexerica.projects.vault_choices_failed', error)
})
// Plans gave way to approval decisions (#2316). Idempotent.
const cancelledPlans = await cancelOpenAgentPlans()

if (cancelledPlans > 0) {
  logEvent('info', 'backend.migration.agent_plans_cancelled', { plans: cancelledPlans })
}

await restoreStrandedBotChats()
await backfillPersonalTokenExpiry()
await startMexericaJobs()

// A queued message starts when the turn ahead lets go; a runtime back wakes its agents.
installQueuedTurnStarter(startQueuedTurn)
installRuntimeWake((teamId, endpoint) => void wakeOnRuntime(teamId, endpoint))
await dashboardRefreshScheduler.init()
if (await initTriggerScheduler()) logEvent('info', 'backend.trigger_scheduler.ready')

if (await initJournalSealer()) {
  logEvent('info', 'backend.journal_sealer.ready')
}

conversationAutoArchive.init()
// Track A 2.2: hourly retention-score recompute (idempotent full upsert).
initMemoryRetentionRollup()
reportEncoderFailures()
localEncoder(config.memoryEncoderDir)
startMemoryReview()
logEvent('info', 'backend.memory_retention_rollup.ready')

// Counts turns stranded on an unanswered tool call — the one agent failure no
// request can observe, because it IS the missing request.
initStuckTurnProbe()
startReminderSweeper()
logEvent('info', 'backend.stuck_turn_probe.ready')

startAgentRunStallSweeper()
const stopBotImportCleanup = startBotImportCleanup()
const stopDecisionExpirySweep = startDecisionExpirySweep()
const stopLiveActivityIdleSweep = startLiveActivityIdleSweep()
const stopFreeBoxSweep = startFreeBoxSweep()
const stopBoxUpdateSweep = startBoxUpdateSweep()
const stopWebhookDelivery = startWebhookDelivery()
const stopRuntimeHandoffAdoption = startRuntimeHandoffAdoption()
const stopWhatsAppPoller = UPSTREAM_WHATSAPP_ENABLED ? startWhatsAppPoller() : null

if (await initDiscordGateway()) logEvent('info', 'backend.discord_gateway.ready')
startHealthTelemetry()
startEventLoopStallLog()

// Bun only prints these; log them so the next one names its request and time.
process.on('unhandledRejection', (error) => {
  logError('backend.unhandled_rejection', error)
})

const tls = devTlsOptions()

// Both listeners. Bun defaults to a 10s idle timeout, which drops a legitimately
// slow request (e.g. a burst of reads while MongoDB is reachable only over a
// high-latency path) mid-flight — the client sees "other side closed". Raise it
// so slow requests complete instead of failing; healthy requests close normally
// well before this, so it's inert in prod.
const listen = { hostname: config.server.listenHost, idleTimeout: 120, websocket }

const server = Bun.serve({
  ...listen,
  port: config.port,
  ...(tls ? { tls } : {}),
  async fetch(req, bunServer) {
    // No global shutdown gate here: readiness (→503) drains the LB and new agent
    // runs are gated at registration, so resumes/in-flight requests keep working
    // during the drain window. server.stop() is the point we stop new connections.
    return app.fetch(req, { server: bunServer })
  },
})

logEvent('info', 'backend.server.listening', {
  protocol: tls ? 'https' : 'http',
  host: config.server.listenHost ?? '0.0.0.0',
  port: config.port,
})

const devHttpServer = config.server.devHttpPort
  ? Bun.serve({
      ...listen,
      port: config.server.devHttpPort,
      fetch: (req, bunServer) => app.fetch(req, { server: bunServer }),
    })
  : undefined

const gestaoServer = startGestaoServer(listen)

const shutdownBudget = config.shutdown

if (!shutdownBudget.fitsWithinGrace) {
  logEvent('error', 'backend.shutdown.budget_exceeds_grace_period', {
    ...shutdownBudget,
    hint:
      'terminationGracePeriodSeconds is too small for even the fixed HTTP drain + guard flush; ' +
      'this pod will be SIGKILLed mid-shutdown. Raise it on the Deployment.',
  })
} else if (shutdownBudget.clamped) {
  logEvent('warn', 'backend.shutdown.budget_clamped', {
    ...shutdownBudget,
    hint:
      'The requested drain does not fit in terminationGracePeriodSeconds and was reduced. ' +
      'Raise terminationGracePeriodSeconds (and TERMINATION_GRACE_SECONDS alongside it) to ' +
      'give in-flight agent turns their full window.',
  })
} else {
  logEvent('info', 'backend.shutdown.budget_ready', shutdownBudget)
}

let shutdownStarted = false

async function shutdown(sig: string) {
  if (shutdownStarted) return
  shutdownStarted = true
  logEvent('info', 'backend.shutdown.started', { signal: sig })
  markLeaving()
  // 1. Stop schedulers and background loops so nothing new touches storage.
  dashboardRefreshScheduler.shutdown()
  shutdownDiscordGateway()
  stopWhatsAppPoller?.()
  shutdownMemoryRetentionRollup()
  stopMemoryReview()
  closeLocalEncoder()
  conversationAutoArchive.shutdown()
  shutdownStuckTurnProbe()
  stopBotImportCleanup()
  stopDecisionExpirySweep()
  stopLiveActivityIdleSweep()
  stopFreeBoxSweep()
  stopBoxUpdateSweep()
  stopWebhookDelivery()
  const mexericaStopped = stopMexericaJobs()
  const workersStopped = Promise.allSettled([quiesceAgentWorkers(), shutdownJournalSealer()])

  const { lbGraceMs, agentDrainForcePauseAtMs } = shutdownBudget
  const callsEnded = endCallsForRestart(lbGraceMs, lbGraceMs + agentDrainForcePauseAtMs)

  // Requests still arrive until the load balancer sees /health/ready return 503; refuse only then.
  await new Promise((r) => setTimeout(r, shutdownBudget.lbGraceMs))
  markShuttingDown()

  // 2. Drain in-flight agent SSE runs first: one force-closed mid-stream reaches clients as a 502.
  try {
    await drainInFlightAgentRuns(shutdownBudget.agentDrainForcePauseAtMs)
  } catch (err) {
    logError('backend.shutdown.agent_run_drain_failed', err, {
      drain_deadline_ms: shutdownBudget.agentDrainDeadlineMs,
      force_pause_at_ms: shutdownBudget.agentDrainForcePauseAtMs,
    })
  }

  await callsEnded

  // 3. A force-paused turn keeps running, and its output comes here until this connection
  // closes. Hand it and other carried work to a ready replica now, not after the HTTP drain.
  stopRuntimeHandoffAdoption()
  try {
    await publishRuntimeHandoffs()
  } catch (err) {
    logError('backend.shutdown.runtime_handoff_failed', err)
  }

  // 4. Send computers to a ready replica (their tunnels never end on their own), then drain HTTP.
  // The force stop waits for them too: one it cuts ends its sessions after storage is closed.
  const tunnelsClosed = closeTunnelsForRestart()

  const streamsClosed = closeStreamsForRestart(config.streamSpreadMs)

  void gestaoServer?.stop(true)

  await stopHttpWithDeadline(
    server,
    devHttpServer,
    shutdownBudget.httpDrainMs,
    Promise.all([workersStopped, tunnelsClosed, streamsClosed, mexericaStopped]),
  )

  // 5. Flush busy-guard releases before Redis closes; the owner-lease sweep covers later ones.
  await Promise.allSettled([
    flushGuardWrites(shutdownBudget.guardFlushMs).catch((err: unknown) => {
      logError('backend.shutdown.guard_flush_failed', err, {
        flush_deadline_ms: shutdownBudget.guardFlushMs,
      })
    }),
    flushTraceWrites(shutdownBudget.guardFlushMs).catch((error: unknown) => {
      logError('backend.shutdown.trace_flush_failed', error)
    }),
  ])
  await closeAgentWorkerQueues()

  // 6. Flush exporters while storage is open, so work detached by server.stop(true) still succeeds.
  await Promise.allSettled([
    shutdownPostHog(),
    import('@/otel/bootstrap')
      .then(({ shutdownTelemetry }) => shutdownTelemetry())
      .catch((err: unknown) => {
        logError('backend.shutdown.telemetry_shutdown_failed', err)
      }),
  ])

  // 7. Let transcript writes started by closed tunnels land, then close storage and exit at once.
  await drainAgentProducers(shutdownBudget.guardFlushMs)
  await Promise.allSettled([closeRedis(), closeDb()])
  process.exit(0)
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => void shutdown(sig))
}
