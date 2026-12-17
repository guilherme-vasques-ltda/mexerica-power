// Mexerica (MEP-902): atomic turn-binding fences for runtime handoff adoption and terminal cleanup.
import { agentConversations, liveAttachment } from '@/lib/agent/db/shared'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { RuntimeHandoff } from '@/lib/claude-code-preview/runtime-handoff-store'

export type HandoffTurnMode = 'active' | 'handedOff' | 'untagged'
export type HandoffTurnCheck =
  { ok: true; mode: HandoffTurnMode; activeTurnOrigin?: AgentSessionOrigin } | { ok: false }
export type HandoffAdoptionInput = {
  sessionId: string
  teamId: string
  ownerUserId: string
  adoptionId: string
  mode: HandoffTurnMode
  turnKey?: string
  turnOrigin?: AgentSessionOrigin
  now?: Date
  leaseMs?: number
}
export type HandoffCleanupStore = {
  clearConversationHandedOffTurn: typeof clearConversationHandedOffTurn
  releaseConversationHandoffAdoption: typeof releaseConversationHandoffAdoption
}
export type HandoffConfirmStore = {
  getConversationBySessionId: (sessionId: string) => Promise<AgentConversation | null>
  confirmConversationHandoffAdoption?: typeof confirmConversationHandoffAdoption
}

/** Lease duration for an active handoff adoption (matches HANDOFF_MAX_AGE_MS = 15 minutes). */
export const HANDOFF_ADOPTION_LEASE_MS = 15 * 60_000

/** Thrown inside `attachOpenAbSession` when the pre-RPC handoff fence fails right before `loadSession`. */
export class StaleHandoffAbortError extends Error {
  constructor(message = 'Handoff superseded before runtime loadSession') {
    super(message)
    this.name = 'StaleHandoffAbortError'
  }
}

export function handoffAdoptionInput(
  handoff: RuntimeHandoff,
  mode: HandoffTurnMode,
  adoptionId: string,
): HandoffAdoptionInput {
  return {
    sessionId: handoff.conversationId,
    teamId: handoff.teamId,
    ownerUserId: handoff.ownerUserId,
    adoptionId,
    mode,
    turnKey: handoff.turnKey,
    turnOrigin: handoff.turnOrigin,
  }
}

function evaluateTaggedHandoff(
  handoff: RuntimeHandoff,
  ctx: AgentConversation['claudeCodePreviewContext'],
): HandoffTurnCheck {
  if (!handoff.turnKey) return { ok: false }
  if (
    ctx?.activeTurnKey === handoff.turnKey &&
    (!handoff.turnOrigin || ctx.activeTurnOrigin === handoff.turnOrigin)
  )
    return { ok: true, mode: 'active', activeTurnOrigin: ctx.activeTurnOrigin }

  return !ctx?.activeTurnKey && ctx?.handedOffTurnKey === handoff.turnKey
    ? { ok: true, mode: 'handedOff' }
    : { ok: false }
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

function adoptionBaseFilter(input: HandoffAdoptionInput): Record<string, unknown> {
  const base = { sessionId: input.sessionId, teamId: input.teamId, userId: input.ownerUserId }

  if (input.mode === 'active') {
    return {
      ...base,
      'claudeCodePreviewContext.activeTurnKey': input.turnKey,
      ...(input.turnOrigin
        ? { 'claudeCodePreviewContext.activeTurnOrigin': input.turnOrigin }
        : {}),
    }
  }
  if (input.mode === 'handedOff') {
    return {
      ...base,
      'claudeCodePreviewContext.activeTurnKey': { $exists: false },
      'claudeCodePreviewContext.handedOffTurnKey': input.turnKey,
    }
  }

  return { ...base, 'claudeCodePreviewContext.activeTurnKey': { $exists: false } }
}

/** Atomically acquires exclusive adoption ownership; refuses to overwrite an unexpired adoption. */
export async function acquireConversationHandoffAdoption(
  input: HandoffAdoptionInput,
): Promise<boolean> {
  const now = input.now ?? new Date()
  const expiresAt = new Date(now.getTime() + (input.leaseMs ?? HANDOFF_ADOPTION_LEASE_MS))
  const result = await agentConversations().updateOne(
    {
      ...adoptionBaseFilter(input),
      $or: [
        { 'claudeCodePreviewContext.handoffAdoptionId': { $exists: false } },
        { 'claudeCodePreviewContext.handoffAdoptionExpiresAt': { $lte: now } },
      ],
    },
    {
      $set: {
        'claudeCodePreviewContext.handoffAdoptionId': input.adoptionId,
        'claudeCodePreviewContext.handoffAdoptionExpiresAt': expiresAt,
      },
    },
  )

  return result.matchedCount !== 0
}

/** Confirms this exact `adoptionId` still holds an unexpired lease; never overwrites ownership. */
export async function confirmConversationHandoffAdoption(
  input: HandoffAdoptionInput,
): Promise<boolean> {
  const now = input.now ?? new Date()
  const expiresAt = new Date(now.getTime() + (input.leaseMs ?? HANDOFF_ADOPTION_LEASE_MS))
  const result = await agentConversations().updateOne(
    {
      ...adoptionBaseFilter(input),
      'claudeCodePreviewContext.handoffAdoptionId': input.adoptionId,
      'claudeCodePreviewContext.handoffAdoptionExpiresAt': { $gt: now },
    },
    { $set: { 'claudeCodePreviewContext.handoffAdoptionExpiresAt': expiresAt } },
  )

  return result.matchedCount !== 0
}

const UNSET_LEASE = {
  'claudeCodePreviewContext.handoffAdoptionId': '',
  'claudeCodePreviewContext.handoffAdoptionExpiresAt': '',
} as const

/** Releases this adopter's lease without touching `handedOffTurnKey` or a newer turn. */
export async function releaseConversationHandoffAdoption(
  sessionId: string,
  teamId: string,
  adoptionId: string,
): Promise<void> {
  await agentConversations().updateOne(
    { sessionId, teamId, 'claudeCodePreviewContext.handoffAdoptionId': adoptionId },
    { $unset: UNSET_LEASE },
  )
}

/** Clears `handedOffTurnKey` and adoption lease on terminal continuation completion. */
export async function clearConversationHandedOffTurn(
  sessionId: string,
  teamId: string,
  turnKey: string,
  adoptionId?: string,
): Promise<void> {
  const ownerFilter = adoptionId
    ? {
        $or: [
          { 'claudeCodePreviewContext.handoffAdoptionId': adoptionId },
          { 'claudeCodePreviewContext.handoffAdoptionId': { $exists: false } },
        ],
      }
    : {}

  await agentConversations().updateOne(
    {
      sessionId,
      teamId,
      'claudeCodePreviewContext.handedOffTurnKey': turnKey,
      'claudeCodePreviewContext.activeTurnKey': { $exists: false },
      ...ownerFilter,
    },
    { $unset: { 'claudeCodePreviewContext.handedOffTurnKey': '' as const, ...UNSET_LEASE } },
  )
}

/** Serializes final confirmation and `loadSession` admission against new-turn starts. */
export async function confirmHandoffBeforeLoad(input: {
  handoff: RuntimeHandoff
  expectedMode: HandoffTurnMode
  adoptionId: string
  store: HandoffConfirmStore
  hasActiveRun: (ownerUserId: string, sessionId: string) => Promise<unknown>
  claimSessionRun: (ownerUserId: string, sessionId: string) => Promise<(() => void) | null>
}): Promise<(() => void) | null> {
  const { handoff, expectedMode, store } = input
  const releaseClaim = await input.claimSessionRun(handoff.ownerUserId, handoff.conversationId)

  if (!releaseClaim) return null
  try {
    const latest = await store.getConversationBySessionId(handoff.conversationId)
    const recheck = evaluateHandoffTurn(handoff, latest)
    const blocked =
      !recheck.ok ||
      recheck.mode !== expectedMode ||
      (Boolean(handoff.abandonedStreamId) &&
        (!liveAttachment(latest) ||
          Boolean(await input.hasActiveRun(handoff.ownerUserId, handoff.conversationId))))
    const confirm = store.confirmConversationHandoffAdoption ?? confirmConversationHandoffAdoption
    const ok =
      !blocked && (await confirm(handoffAdoptionInput(handoff, expectedMode, input.adoptionId)))

    if (ok) return releaseClaim
    releaseClaim()

    return null
  } catch (error) {
    releaseClaim()
    throw error
  }
}

export async function releasePublishedHandoffAdoptions(
  sessions: { conversationId: string; teamId: string; handoffAdoptionId?: string }[],
  release: typeof releaseConversationHandoffAdoption,
): Promise<void> {
  await Promise.all(
    sessions.map((s) => {
      const id = s.handoffAdoptionId

      if (!id) return Promise.resolve()
      s.handoffAdoptionId = undefined

      return release(s.conversationId, s.teamId, id).catch(() => null)
    }),
  )
}

export function clearOrReleaseHandoffTurn(
  sessionId: string,
  teamId: string,
  turnKey: string | undefined,
  adoptionId: string | undefined,
  store: HandoffCleanupStore,
): Promise<void> {
  if (turnKey) return store.clearConversationHandedOffTurn(sessionId, teamId, turnKey, adoptionId)

  return adoptionId
    ? store.releaseConversationHandoffAdoption(sessionId, teamId, adoptionId)
    : Promise.resolve()
}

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
  store: HandoffCleanupStore,
): void {
  const { turnKey, handoffAdoptionId } = session

  if (
    (!turnKey && !handoffAdoptionId) ||
    session.activeTurn ||
    (observed.kind !== 'complete' && observed.reason === 'runtime_connection_lost')
  )
    return
  Object.assign(session, {
    turnKey: undefined,
    turnOrigin: undefined,
    handoffAdoptionId: undefined,
  })
  const { conversationId, teamId } = session

  void clearOrReleaseHandoffTurn(conversationId, teamId, turnKey, handoffAdoptionId, store).catch(
    () => null,
  )
}
