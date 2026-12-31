// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import * as agentDb from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/read-state'
import { liveAttachment } from '@/lib/agent/db/shared'
import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store/ownership'
import { backfillRunIndexes, sweepAbandonedAgentRuns } from '@/lib/agent/run-store/run-index'
import { ownerKey } from '@/lib/agent/run-store/shared'
import { sweepQueuedSessions } from '@/lib/agent/session-released'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError, logEvent } from '@/lib/observability'
import { withRedis } from '@/lib/redis'
import { coordinationOnlyFor } from '@/mexerica/berga/full-access'
import { markResumedTurn } from '@/mexerica/act-alone/outside'
import * as admission from '@/mexerica/handoff-admission'
import * as fence from '@/mexerica/handoff-turn-fence'

import { sessionsByConversation } from './agent-chat-registry'
import { resolveConversationChatRuntime } from './conversation-chat-route'
import { previewSessionAccess } from './credentials-mcp'
import { nuphosToolsVersion } from './nuphos-tools-mcp'
import { openConversationSession } from './open-conversation-session'
import { parseSessionExecutionState } from './runtime-execution-snapshot'
import {
  HANDOFF_MAX_AGE_MS,
  ackRuntimeHandoff,
  claimRuntimeHandoffs,
  requeueRuntimeHandoff,
} from './runtime-handoff-claim'
import {
  advertiseRuntimeHandoffs,
  runtimeHandoffField as field,
  sessionHandoff,
} from './runtime-handoff-store'

import type { RuntimeHandoff } from './runtime-handoff-store'
import type { TeamPreviewClient, TeamSession } from './team-openab-runtime'

export type { RuntimeHandoff } from './runtime-handoff-store'

const ADOPT_INTERVAL_MS = 2_000
const MAX_ADOPT_ATTEMPTS = 5
const OFFLINE_RETRY_DELAY_MS = 10_000
/** Shutdown has seconds to spare; a runtime that cannot answer by then is not waited for. */
const RUNTIME_STATE_PROBE_MS = 1_000
const RUNTIME_OWNED_PHASES = new Set([
  'resume_disconnected',
  'resume_pending',
  'resuming',
  'background_tools',
])

// Sessions whose output this replica still carries; idle sessions need nobody.
async function sessionsToHandOff(): Promise<TeamSession[]> {
  const sessions = await Promise.all(
    [...sessionsByConversation.values()].map(async (session) => {
      if (session.activeTurn && !session.activeTurn.cancelled) return session
      if (session.autonomousTranscriptOpen) return session
      // Adopted from another replica and not over yet: it may work for long without any output.
      if (session.handoffAdoptionId) return session
      const state = await Promise.race([
        session.client
          .getSessionExecutionState(session.openabSessionId)
          .then(parseSessionExecutionState)
          .catch(() => null),
        Bun.sleep(RUNTIME_STATE_PROBE_MS).then(() => null),
      ])

      return RUNTIME_OWNED_PHASES.has(state?.phase ?? '') ? session : undefined
    }),
  )

  return sessions.filter((session) => session !== undefined)
}

/**
 * Let go of every session and close this replica's transports, then advertise
 * the sessions that need a new carrier. Closing first matters: the gateway
 * routes a running turn's output to the connection that started it until that
 * connection goes away. An idle session is let go of too: left observed, a
 * transport it loses later, such as a computer leaving another draining
 * replica, would run its reattach after storage closed (#4866).
 */
export async function publishRuntimeHandoffs(): Promise<number> {
  const sessions = await sessionsToHandOff()
  const at = Date.now()
  const handoffs = sessions.map((session) => ({ ...sessionHandoff(session), at }))
  const clients = new Set<TeamPreviewClient>()

  for (const session of sessionsByConversation.values()) {
    session.stopObserving?.()
    clients.add(session.client)
  }
  for (const client of clients) client.close()

  if (handoffs.length === 0) return 0
  await fence.releasePublishedHandoffAdoptions(sessions, agentDb.releaseConversationHandoffAdoption)
  await advertiseRuntimeHandoffs(handoffs)

  return handoffs.length
}

const skipStaleHandoff = (handoff: RuntimeHandoff): 'skipped' => {
  logEvent('info', 'agent.runtime_handoff.stale_turn_skipped', {
    team_id: handoff.teamId,
    session_id: handoff.conversationId,
  })

  return 'skipped'
}

/** Resume the session on this replica so its observer carries the rest of the turn. */
export async function adoptRuntimeHandoff(
  handoff: RuntimeHandoff,
): Promise<admission.HandoffAdoptionOutcome> {
  const conversation = await agentDb.getConversationBySessionId(handoff.conversationId)

  if (conversation?.teamId !== handoff.teamId || conversation.userId !== handoff.ownerUserId)
    throw new Error('The handed-off conversation is not in this team')
  const initialCheck = fence.evaluateHandoffTurn(handoff, conversation)

  if (!initialCheck.ok) return skipStaleHandoff(handoff)
  const activeTurnMatches = initialCheck.mode === 'active'
  const activeTurnOrigin = initialCheck.activeTurnOrigin

  if (handoff.abandonedStreamId) {
    // A new turn or a runtime move supersedes this stale lease. Never create a
    // replacement runtime session as a side effect of crash recovery.
    if (!liveAttachment(conversation)) return 'skipped'
    if (await getActiveAgentRunForSession(handoff.ownerUserId, handoff.conversationId))
      return 'skipped'
  }
  const { endpoint } = await resolveConversationChatRuntime(handoff.teamId, conversation, {
    userId: handoff.actorUserId,
  })

  if (!endpoint) throw new Error('The handed-off conversation has no runtime to resume on')
  if (
    handoff.abandonedStreamId &&
    !sameRuntimeUrl(liveAttachment(conversation)?.runtimeUrl, endpoint.url)
  )
    return 'skipped'
  const access = await previewSessionAccess(
    handoff.conversationId,
    handoff.teamId,
    handoff.actorUserId,
    handoff.ownerUserId,
    {
      external: endpoint.external,
      backendUrl: endpoint.backendUrl,
      humanTurn: handoff.humanTurn,
      ...(activeTurnMatches && handoff.turnKey ? { turnKey: handoff.turnKey } : {}),
      ...(activeTurnMatches && handoff.turnKey && (handoff.turnOrigin ?? activeTurnOrigin)
        ? { turnOrigin: handoff.turnOrigin ?? activeTurnOrigin }
        : {}),
      parentSessionId: conversation.parentSessionId,
      sessionHomeEpoch: conversation.sessionHomeEpoch,
      bot: isBot(conversation),
      ...(coordinationOnlyFor(conversation) ? { coordinationOnly: true } : {}),
      agentRuntime: endpoint.provider ?? 'claude-code',
      toolsVersion: await nuphosToolsVersion({
        userId: handoff.actorUserId,
        conversationOwnerUserId: handoff.ownerUserId,
        teamId: handoff.teamId,
        sessionId: handoff.conversationId,
      }),
    },
  )
  const abandonedStreamId = handoff.abandonedStreamId

  if (
    abandonedStreamId &&
    (await withRedis((redis) => redis.get(ownerKey(handoff.ownerUserId, abandonedStreamId))))
  )
    return 'skipped'
  const stale = sessionsByConversation.get(field(handoff))

  if (stale?.activeTurn) return 'skipped'
  const adoptionId = randomUUID()
  const expectedGeneration = conversation.claudeCodePreviewGeneration
  const input = fence.handoffAdoptionInput(
    handoff,
    initialCheck.mode,
    adoptionId,
    expectedGeneration,
  )

  if (!(await agentDb.acquireConversationHandoffAdoption(input))) {
    const latest = await agentDb.getConversationBySessionId(handoff.conversationId)

    if (fence.evaluateHandoffTurn(handoff, latest).ok) return 'contended'

    return skipStaleHandoff(handoff)
  }
  if (stale) {
    stale.stopObserving?.()
    sessionsByConversation.delete(field(handoff))
  }
  try {
    await markResumedTurn(handoff, conversation)
    await fence.withHandoffAdoptionRenewal(
      input,
      (renewal) =>
        openConversationSession(
          handoff.teamId,
          handoff.conversationId,
          handoff.actorUserId,
          conversation.metadata?.locale ?? handoff.locale,
          endpoint,
          access.mcpServers,
          undefined,
          { provider: endpoint.provider ?? 'claude-code', env: access.runtimeEnv },
          undefined,
          handoff.ownerUserId,
          {
            turnKey: handoff.turnKey,
            turnOrigin: handoff.turnOrigin,
            handoffAdoptionId: adoptionId,
            confirmBeforeLoad: () =>
              admission.confirmHandoffBeforeLoad({
                handoff,
                expectedMode: initialCheck.mode,
                adoptionId,
                expectedGeneration,
                renewal,
                store: agentDb,
                hasActiveRun: getActiveAgentRunForSession,
                claimSessionRun: claimAgentRunForSession,
              }),
          },
        ),
      agentDb.confirmConversationHandoffAdoption,
    )
  } catch (error) {
    await agentDb
      .releaseConversationHandoffAdoption(handoff.conversationId, handoff.teamId, adoptionId)
      .catch(() => null)
    if (error instanceof admission.HandoffContentionError) return 'contended'
    if (error instanceof fence.StaleHandoffAbortError) return skipStaleHandoff(handoff)
    throw error
  }
  logEvent('info', 'agent.runtime_handoff.adopted', {
    team_id: handoff.teamId,
    session_id: handoff.conversationId,
    handoff_age_ms: Date.now() - handoff.at,
  })

  return 'adopted'
}

export async function adoptRuntimeHandoffs(
  adopt: (handoff: RuntimeHandoff) => Promise<unknown> = adoptRuntimeHandoff,
): Promise<void> {
  if (isShuttingDown()) return

  for (const handoff of await claimRuntimeHandoffs()) {
    await admission.runHandoffAdoption(handoff, adopt, {
      maxAttempts: MAX_ADOPT_ATTEMPTS,
      maxAgeMs: HANDOFF_MAX_AGE_MS,
      offlineRetryDelayMs: OFFLINE_RETRY_DELAY_MS,
      enqueue: (next) => requeueRuntimeHandoff(handoff, next),
      ack: ackRuntimeHandoff,
    })
  }
}

export function startRuntimeHandoffAdoption(): () => void {
  let running = false
  let cursor = '0'
  let queueCursor = '0'
  const tick = () => {
    if (running) return
    running = true
    void (async () => {
      cursor = await sweepAbandonedAgentRuns(cursor)
      await adoptRuntimeHandoffs()
      queueCursor = await sweepQueuedSessions(queueCursor)
    })()
      .catch((error: unknown) => {
        logError('agent.runtime_handoff.scan_failed', error)
      })
      .finally(() => {
        running = false
      })
  }
  const timer = setInterval(tick, ADOPT_INTERVAL_MS)

  void backfillRunIndexes().catch((error: unknown) => {
    logError('agent.run_index.backfill_failed', error)
  })
  tick()

  return () => {
    clearInterval(timer)
  }
}
