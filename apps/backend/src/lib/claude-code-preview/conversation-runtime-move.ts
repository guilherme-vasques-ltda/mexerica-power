// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

import { conversationSettings, updateConversationSettings } from '@/lib/agent/db/settings-history'
import { agentConversations } from '@/lib/agent/db/shared'
import { deliverWaitingAnswers, wakeWhereReplyFailed } from '@/lib/agent/deliver-waiting-answers'
import { canClaimAgentRun, claimAgentRunForSession } from '@/lib/agent/run-admission'
import { AppError } from '@/lib/errors'
import { fallbackModelPick } from '@/mexerica/ai-fallback/equivalent-models'
import { assertGeneralRuntime } from '@/mexerica/engine/placement'
import { runtimeMoveUpdate, undoableMove } from '@/mexerica/conversation-move/move-update'
import { assertMachineMemoryRoom } from '@/mexerica/machine-memory/admission'

import { sessionsByConversation } from './agent-chat-registry'
import { lastFailedPrompt, resendFailedPrompt } from './failed-turn-retry'
import { resolveLocalRuntimeEndpoint } from './local-runtime-catalog'
import { developmentRuntimeEndpoint, requireRuntimeInstance } from './runtime-catalog'
import { runtimeModelCatalog } from './runtime-models'
import { runtimeProvider } from './runtime-provider'
import { reclaimSessionHome } from './runtime-session-home'
import { offeredSessionConfig } from './session-config-catalog'
import { storedPick } from './session-config-options'

import type { FailedPrompt } from './failed-turn-retry'
import type { SettingsChangeBy } from '@/lib/agent/db/settings-history'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeFallbackReason } from '@/lib/agent/db/timeline-events'
import type { TeamRuntimeEndpoint } from './team-openab-runtime'

export async function moveConversationRuntime(
  conversation: AgentConversation,
  targetId: string,
  userId: string,
  /** A fallback names its reason; `claimed` when the caller already holds the session's run claim.
   *  `by` names who asked and from where; absent, the owner moved it, or a fallback did. */
  options: {
    reason?: RuntimeFallbackReason
    claimed?: boolean
    /** Check whether a fallback can move here without reserving or writing anything. */
    preview?: true
    by?: SettingsChangeBy
    equivalentModel?: { from: string; to: string }
    /** Mexerica (MEP-1018): the project folder, when the destination has it too. */
    workspace?: NonNullable<AgentConversation['workspace']>
    /** Never stops a turn: a busy conversation refuses the move and nothing changes. */
    whenIdle?: boolean
    /** Mexerica (MEP-2769): goes back to what the last move left, when `targetId` is where it left from. */
    undo?: boolean
    /** Mexerica (MEP-1353): runs once the session claim and lock are held, before the move commits. */
    beforeCommit?: () => Promise<void>
  } = {},
) {
  const teamId = conversation.teamId
  const ownerId = conversation.userId

  if (!teamId || conversation.userId !== userId)
    throw new AppError(403, 'conversation_read_only', 'Only the conversation owner can move it.')
  if (conversation.botTopicModel && targetId !== conversation.botTopicModel.runtimeId)
    throw new AppError(409, 'model_unavailable', 'This topic uses its selected connection.')
  const provider = runtimeProvider(conversation.agentRuntime)

  assertGeneralRuntime(provider, conversation.runtimeId, targetId)
  const target = await requireRuntimeInstance(teamId, targetId, userId)

  // Only the conversation history moves: it reaches a freshly created inner
  // session as the plain-text preamble previewHistoryPreamble builds from the
  // stored transcript, so Claude Code ↔ Codex is just another move. Files stay
  // behind, since every conversation on a runtime shares its /workspace.
  if (options.undo) undoableMove(conversation, target.id)
  if (conversation.runtimeId === target.id)
    return { runtimeId: target.id, runtimeLabel: target.label, agentRuntime: target.provider }
  // Mexerica (MEP-1018): no move, by a person, a Task or a fallback, onto a machine above its RAM limit.
  await assertMachineMemoryRoom(target.id)
  const endpoints: TeamRuntimeEndpoint[] = []
  const development = developmentRuntimeEndpoint(target.provider)

  if (development) endpoints.push(development)
  if (target.kind === 'local')
    endpoints.push(await resolveLocalRuntimeEndpoint(teamId, target.id, userId, 'transport'))
  const endpoint = endpoints.find((entry) => entry.runtimeId === target.id)

  if (!endpoint)
    throw new AppError(409, 'runtime_starting', 'The destination agent is not ready yet.')
  const scope = {
    sessionId: conversation.sessionId,
    teamId,
    userId: ownerId,
    // A group chat has no runtime of its own.
    kind: { $ne: 'channel' as const },
    runtimeId: conversation.runtimeId ?? { $exists: false },
    $or: [
      { runtimeOperation: { $exists: false } },
      { 'runtimeOperation.expiresAt': { $lte: new Date() } },
    ],
  }
  const moving = () =>
    new AppError(
      409,
      'runtime_moving',
      'This conversation changed or is already being moved. Refresh and try again.',
    )
  const placement = {
    runtimeId: target.id,
    runtimeLabel: target.label,
    agentRuntime: target.provider,
  }
  const catalog = (model?: string) => runtimeModelCatalog(teamId, target.id, model, userId)

  if (options.preview) {
    const latest = await agentConversations().findOne(scope)

    if (!latest) throw moving()
    if (
      !options.claimed &&
      !(await canClaimAgentRun(ownerId, conversation.sessionId, true, { readOnly: true }))
    )
      throw busyMove()
    if (options.equivalentModel) {
      assertEquivalentModel(latest, options.equivalentModel.from)
      await fallbackModelPick(options.equivalentModel.to, {}, (pick) =>
        offeredSessionConfig(catalog, pick),
      )
    }

    return placement
  }

  const token = randomUUID()
  const locked = await agentConversations().updateOne(scope, {
    $set: { runtimeOperation: { token, expiresAt: new Date(Date.now() + 10 * 60_000) } },
  })

  if (!locked.matchedCount) throw moving()
  let release: (() => void) | null = null
  let retry: FailedPrompt | null | undefined

  try {
    const stopTurn = !options.reason && !options.whenIdle

    release = options.claimed ? () => {} : await claimSession(conversation, stopTurn)
    if (!release) throw busyMove()
    await requireRuntimeInstance(teamId, target.id, userId)
    const latest = await agentConversations().findOne({
      sessionId: conversation.sessionId,
      teamId,
      userId: ownerId,
      'runtimeOperation.token': token,
    })
    const equivalent = options.equivalentModel
    const settingsRevision = latest?.settingsRevision ?? { $exists: false }

    if (equivalent) assertEquivalentModel(latest, equivalent.from)

    // A person's move, likely off a runtime that just failed a turn: it runs again there.
    retry = options.reason ? null : await lastFailedPrompt(conversation.sessionId, ownerId)
    const saved = latest?.claudeCodePreview
      ? storedPick(latest.claudeCodePreview)
      : latest?.initialSessionConfig
    // The choices the destination still offers, and its own effort and fast
    // where none is, so the moved Task never runs on a level nobody sees.
    // Another provider's ids mean nothing there: its choices start over.
    const sameProvider = target.provider === provider
    const preferred = sameProvider ? (saved ?? {}) : {}
    const pick = equivalent
      ? await fallbackModelPick(equivalent.to, preferred, (selection) =>
          offeredSessionConfig(catalog, selection),
        )
      : await offeredSessionConfig(catalog, preferred).then(
          ({ kept }) => kept,
          () => (sameProvider ? (saved ?? {}) : undefined),
        )
    const { update, revived } = runtimeMoveUpdate({
      latest,
      conversation,
      target,
      userId,
      provider,
      saved,
      pick,
      workspace: options.workspace,
      undo: options.undo,
    })
    const by: SettingsChangeBy = {
      ...(options.by ??
        (options.reason
          ? { actorId: 'system', via: 'runtime_fallback', reason: options.reason }
          : { actorId: userId, via: 'runtime_move' })),
      ...(retry ? { retrying: true as const } : {}),
    }

    await options.beforeCommit?.()

    const result = await updateConversationSettings(
      {
        sessionId: conversation.sessionId,
        teamId,
        userId: ownerId,
        ...(equivalent ? { settingsRevision } : {}),
        'runtimeOperation.token': token,
        'runtimeOperation.expiresAt': { $gt: new Date() },
      },
      update,
      by,
    )

    if (!result.matchedCount)
      throw new AppError(
        409,
        'runtime_move_conflict',
        'The conversation changed before the move completed. Refresh and retry.',
      )
    // Not on an archived one: the archive queued that home again, to reclaim it.
    if (revived)
      await agentConversations().updateOne(
        { sessionId: conversation.sessionId, teamId, archivedAt: { $exists: false } },
        { $pull: { archiveHomePendingEpochs: revived } },
      )
    closeMovedSession(teamId, conversation.sessionId)
  } finally {
    // Unlock first: the release starts any queued message, which a lock refuses.
    // A failed unlock still releases; the lock expires, the claim would not.
    try {
      await agentConversations().updateOne(
        { sessionId: conversation.sessionId, teamId, 'runtimeOperation.token': token },
        { $unset: { runtimeOperation: '' } },
      )
    } finally {
      release?.()
    }
  }
  if (retry) resendFailedPrompt(conversation.sessionId, retry)
  // A Bot that could not reply in a chat answers there now.
  if (!options.reason) void wakeWhereReplyFailed(conversation.sessionId)
  void deliverWaitingAnswers(conversation.sessionId)

  return placement
}

const busyMove = () =>
  new AppError(
    409,
    'conversation_busy',
    'The current response has not stopped yet. Try the move again.',
  )

function assertEquivalentModel(latest: AgentConversation | null, model: string) {
  if (!latest || conversationSettings(latest).model?.value !== model)
    throw new AppError(409, 'runtime_move_conflict', 'The conversation changed. Refresh and retry.')
}

/** How long a person's move waits for the turn it stopped to end. */
const STOP_WAIT_MS = 15_000

/**
 * The session's run claim. A person's move stops the turn holding it, as Stop does,
 * and takes it once that turn has ended; a fallback or `whenIdle` never stops one.
 */
async function claimSession(conversation: AgentConversation, stopTurn: boolean) {
  const claim = () => claimAgentRunForSession(conversation.userId, conversation.sessionId, true)
  const release = await claim()

  if (release || !stopTurn) return release
  // Lazy so importing the move does not pull in the route graph.
  const { stopConversationTurn } = await import('@/routes/agent/run-cancel')

  await stopConversationTurn(conversation)
  const until = Date.now() + STOP_WAIT_MS
  let stopped = await claim()

  while (!stopped && Date.now() < until) {
    await sleep(250)
    stopped = await claim()
  }

  return stopped
}

/**
 * The old runtime keeps an idle session for resuming, which a moved one never is: end it,
 * then reclaim what already may be. Best effort: the runtime's idle sweep frees the rest.
 */
export function closeMovedSession(teamId: string, conversationId: string) {
  const key = `${teamId}:${conversationId}`
  const session = sessionsByConversation.get(key)

  session?.stopObserving?.()
  sessionsByConversation.delete(key)
  void (session?.client.closeSession(session.openabSessionId) ?? Promise.resolve())
    .catch(() => {})
    .then(() => reclaimSessionHome(conversationId))
    .catch(() => {})
}
