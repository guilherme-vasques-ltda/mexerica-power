// Mexerica (MEP-902): atomic turn-binding fences for runtime handoff adoption and terminal cleanup.
import { randomUUID } from 'node:crypto'

import { agentConversations, liveAttachment } from '@/lib/agent/db/shared'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { RuntimeHandoff } from '@/lib/claude-code-preview/runtime-handoff-store'

export type HandoffTurnMode = 'active' | 'handedOff' | 'untagged'

export type HandoffTurnCheck =
  { ok: true; mode: HandoffTurnMode; activeTurnOrigin?: AgentSessionOrigin } | { ok: false }

/** Thrown inside `attachOpenAbSession` when the pre-RPC handoff fence fails right before `loadSession`. */
export class StaleHandoffAbortError extends Error {
  constructor(message = 'Handoff superseded before runtime loadSession') {
    super(message)
    this.name = 'StaleHandoffAbortError'
  }
}

function evaluateTaggedHandoff(
  handoff: RuntimeHandoff,
  ctx: AgentConversation['claudeCodePreviewContext'],
): HandoffTurnCheck {
  if (!handoff.turnKey) return { ok: false }
  const activeTurnKey = ctx?.activeTurnKey
  const activeTurnOrigin = ctx?.activeTurnOrigin

  if (
    activeTurnKey === handoff.turnKey &&
    (!handoff.turnOrigin || activeTurnOrigin === handoff.turnOrigin)
  )
    return { ok: true, mode: 'active', activeTurnOrigin }
  if (!activeTurnKey && ctx?.handedOffTurnKey === handoff.turnKey)
    return { ok: true, mode: 'handedOff' }

  return { ok: false }
}

/** Evaluates whether a handoff record still matches the conversation's durable turn binding. */
export function evaluateHandoffTurn(
  handoff: RuntimeHandoff,
  conversation: AgentConversation | null | undefined,
): HandoffTurnCheck {
  if (conversation?.teamId !== handoff.teamId || conversation.userId !== handoff.ownerUserId)
    return { ok: false }
  const ctx = conversation.claudeCodePreviewContext

  if (handoff.turnKey || handoff.turnOrigin) return evaluateTaggedHandoff(handoff, ctx)

  return ctx?.activeTurnKey ? { ok: false } : { ok: true, mode: 'untagged' }
}

function buildAdoptionTurnFilter(input: {
  mode: HandoffTurnMode
  turnKey?: string
  turnOrigin?: AgentSessionOrigin
}): Record<string, unknown> {
  if (input.mode === 'active') {
    return {
      'claudeCodePreviewContext.activeTurnKey': input.turnKey,
      ...(input.turnOrigin
        ? { 'claudeCodePreviewContext.activeTurnOrigin': input.turnOrigin }
        : {}),
    }
  }
  if (input.mode === 'handedOff') {
    return {
      'claudeCodePreviewContext.activeTurnKey': { $exists: false },
      'claudeCodePreviewContext.handedOffTurnKey': input.turnKey,
    }
  }

  return { 'claudeCodePreviewContext.activeTurnKey': { $exists: false } }
}

/**
 * Atomically verifies and stamps an adoption fence immediately before `loadSession`
 * so a stale handoff racing a newly started turn aborts before opening the runtime.
 */
export async function claimConversationHandoffAdoption(input: {
  sessionId: string
  teamId: string
  ownerUserId: string
  adoptionId: string
  mode: HandoffTurnMode
  turnKey?: string
  turnOrigin?: AgentSessionOrigin
}): Promise<boolean> {
  const result = await agentConversations().updateOne(
    {
      sessionId: input.sessionId,
      teamId: input.teamId,
      userId: input.ownerUserId,
      ...buildAdoptionTurnFilter(input),
    },
    { $set: { 'claudeCodePreviewContext.handoffAdoptionId': input.adoptionId } },
  )

  return result.matchedCount !== 0
}

/**
 * Clears `handedOffTurnKey` when a resumed continuation finishes terminally,
 * guarded by the exact handed-off key, optional `adoptionId`, and absence of a newer active turn.
 */
export async function clearConversationHandedOffTurn(
  sessionId: string,
  teamId: string,
  turnKey: string,
  adoptionId?: string,
): Promise<void> {
  await agentConversations().updateOne(
    {
      sessionId,
      teamId,
      'claudeCodePreviewContext.handedOffTurnKey': turnKey,
      'claudeCodePreviewContext.activeTurnKey': { $exists: false },
      ...(adoptionId
        ? {
            $or: [
              { 'claudeCodePreviewContext.handoffAdoptionId': adoptionId },
              { 'claudeCodePreviewContext.handoffAdoptionId': { $exists: false } },
            ],
          }
        : {}),
    },
    {
      $unset: {
        'claudeCodePreviewContext.handedOffTurnKey': '',
        'claudeCodePreviewContext.handoffAdoptionId': '',
      },
    },
  )
}

/** Re-verifies the conversation and atomically claims the DB fence immediately before `loadSession`. */
export async function confirmHandoffBeforeLoad(input: {
  handoff: RuntimeHandoff
  expectedMode: HandoffTurnMode
  adoptionId?: string
  readConversation: (sessionId: string) => Promise<AgentConversation | null>
  hasActiveRun: (ownerUserId: string, sessionId: string) => Promise<unknown>
  claimAdoption?: typeof claimConversationHandoffAdoption
}): Promise<boolean> {
  const { handoff, expectedMode } = input
  const latest = await input.readConversation(handoff.conversationId)
  const recheck = evaluateHandoffTurn(handoff, latest)

  if (!recheck.ok || recheck.mode !== expectedMode) return false
  if (
    handoff.abandonedStreamId &&
    (!liveAttachment(latest) ||
      (await input.hasActiveRun(handoff.ownerUserId, handoff.conversationId)))
  )
    return false

  return await (input.claimAdoption ?? claimConversationHandoffAdoption)({
    sessionId: handoff.conversationId,
    teamId: handoff.teamId,
    ownerUserId: handoff.ownerUserId,
    adoptionId: input.adoptionId ?? randomUUID(),
    mode: expectedMode,
    turnKey: handoff.turnKey,
    turnOrigin: handoff.turnOrigin,
  })
}

/** Clears handed-off turn state when a terminal update arrives without an open autonomous transcript. */
export function releaseIdleHandedOffSession(
  session: {
    conversationId: string
    teamId: string
    turnKey?: string
    turnOrigin?: AgentSessionOrigin
    handoffAdoptionId?: string
    activeTurn?: unknown
  },
  observed: { kind: string; reason?: string },
  clear: (sessionId: string, teamId: string, turnKey: string, adoptionId?: string) => Promise<void>,
): void {
  if (
    !session.turnKey ||
    session.activeTurn ||
    (observed.kind !== 'complete' && observed.reason === 'runtime_connection_lost')
  )
    return
  const key = session.turnKey
  const adoptionId = session.handoffAdoptionId

  session.turnKey = undefined
  session.turnOrigin = undefined
  session.handoffAdoptionId = undefined
  void clear(session.conversationId, session.teamId, key, adoptionId).catch(() => null)
}
