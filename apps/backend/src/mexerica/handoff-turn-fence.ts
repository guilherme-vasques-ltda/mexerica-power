// Mexerica (MEP-902): atomic turn-binding fences for runtime handoff adoption and terminal cleanup.
import { clearConversationPreviewTurn } from '@/lib/agent/db/conversations-runtime'
import { agentConversations } from '@/lib/agent/db/shared'

import { withHandoffAdoptionRenewal as runWithRenewal } from './resume-fence'

import type { HandoffRenewalState } from './resume-fence'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { RuntimeHandoff } from '@/lib/claude-code-preview/runtime-handoff-store'

export {
  admitSessionResumeGeneration,
  getSessionResumeFence,
  loadRefreshResumeFence,
  resetSessionResumeGenerations,
  resolveRefreshResumeFence,
  setSessionResumeFence,
} from './resume-fence'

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
  previousAdoptionId?: string
  expectedGeneration?: number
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

/** Short acquisition lease aligned to the Redis claim lease (30s) so crashed adopters recover quickly. */
export const HANDOFF_ADOPTION_LEASE_MS = 45_000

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
  expectedGeneration?: number,
): HandoffAdoptionInput {
  return {
    sessionId: handoff.conversationId,
    teamId: handoff.teamId,
    ownerUserId: handoff.ownerUserId,
    adoptionId,
    mode,
    turnKey: handoff.turnKey,
    turnOrigin: handoff.turnOrigin,
    ...(handoff.previousAdoptionId ? { previousAdoptionId: handoff.previousAdoptionId } : {}),
    ...(expectedGeneration !== undefined ? { expectedGeneration } : {}),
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
  // MEP-2052: a dead server's lease that does not say whose turn it was could give a teammate's
  // the owner's access.
  if (
    handoff.abandonedStreamId &&
    handoff.humanTurn === undefined &&
    handoff.actorUserId !== handoff.ownerUserId
  )
    return { ok: false }
  const ctx = conversation.claudeCodePreviewContext

  if (handoff.turnKey || handoff.turnOrigin) return evaluateTaggedHandoff(handoff, ctx)

  return ctx?.activeTurnKey ? { ok: false } : { ok: true, mode: 'untagged' }
}

function generationFilter(expectedGeneration: number | undefined): Record<string, unknown> {
  if (expectedGeneration === undefined) return {}
  if (expectedGeneration === 0) {
    return {
      $and: [
        {
          $or: [
            { claudeCodePreviewGeneration: 0 },
            { claudeCodePreviewGeneration: { $exists: false } },
          ],
        },
      ],
    }
  }

  return { claudeCodePreviewGeneration: expectedGeneration }
}

function adoptionBaseFilter(input: HandoffAdoptionInput): Record<string, unknown> {
  const base = {
    sessionId: input.sessionId,
    teamId: input.teamId,
    userId: input.ownerUserId,
    ...generationFilter(input.expectedGeneration),
  }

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
        ...(input.previousAdoptionId
          ? [{ 'claudeCodePreviewContext.handoffAdoptionId': input.previousAdoptionId }]
          : []),
      ],
    },
    {
      $set: {
        'claudeCodePreviewContext.handoffAdoptionId': input.adoptionId,
        'claudeCodePreviewContext.handoffAdoptionExpiresAt': expiresAt,
      },
      $inc: { 'claudeCodePreviewContext.handoffEpoch': 1 },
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

/** Periodically renews an active adoption lease during long startup, aborting on ownership loss. */
export function withHandoffAdoptionRenewal<T>(
  input: HandoffAdoptionInput,
  run: (renewal: HandoffRenewalState) => Promise<T>,
  confirm: typeof confirmConversationHandoffAdoption = confirmConversationHandoffAdoption,
  intervalMs = Math.floor(HANDOFF_ADOPTION_LEASE_MS / 3),
): Promise<T> {
  return runWithRenewal(input, run, confirm, intervalMs)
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

/** Releases active adoption leases on sessions being handed off gracefully. */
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

/**
 * Clears `handedOffTurnKey` and adoption lease on terminal continuation completion. After a crash
 * the turn is still on record as active: the adopter that carried it to its end closes it too.
 */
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
  if (adoptionId) await clearConversationPreviewTurn(sessionId, teamId, turnKey, { adoptionId })
}

/** Clears handedOffTurnKey or releases adoption lease depending on whether a turnKey is bound. */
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
