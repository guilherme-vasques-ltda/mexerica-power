// Mexerica (MEP-902): atomic turn-binding fences for runtime handoff adoption and terminal cleanup.
import { agentConversations } from '@/lib/agent/db/shared'

import type { SessionResumeFence } from './handoff-admission'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { RuntimeHandoff } from '@/lib/claude-code-preview/runtime-handoff-store'

export {
  clearOrReleaseHandoffTurn,
  confirmHandoffBeforeLoad,
  releaseIdleHandedOffSession,
  releasePublishedHandoffAdoptions,
} from './handoff-admission'

const sessionResumeGenerations = new Map<string, number>()
const sessionResumeFences = new WeakMap<object, SessionResumeFence>()

/** Enforces monotonic generation admission per conversation/session on this replica. */
export function admitSessionResumeGeneration(scopeKey: string, generation: number): boolean {
  const current = sessionResumeGenerations.get(scopeKey)

  if (current !== undefined && generation < current) return false
  if (current === undefined || generation > current)
    sessionResumeGenerations.set(scopeKey, generation)

  return true
}

/** Clears in-process session/resume generation high-water marks (for test isolation). */
export function resetSessionResumeGenerations(): void {
  sessionResumeGenerations.clear()
}

/** Associates a TeamSession with its latest fencing metadata for reconnects. */
export function setSessionResumeFence(
  session: object,
  fence: SessionResumeFence | undefined,
): void {
  if (!fence) sessionResumeFences.delete(session)
  else sessionResumeFences.set(session, fence)
}

/** Reads the fencing metadata associated with a TeamSession (without aborted signals). */
export function getSessionResumeFence(session: object): SessionResumeFence | undefined {
  const stored = sessionResumeFences.get(session)

  if (!stored) return undefined

  return {
    ...(stored.generation !== undefined ? { generation: stored.generation } : {}),
    ...(stored.reservationToken ? { reservationToken: stored.reservationToken } : {}),
  }
}

/** Merges the latest DB generation with any cached same-generation reservation token. */
export function resolveRefreshResumeFence(
  session: object,
  dbGeneration: number | undefined,
): SessionResumeFence | undefined {
  const cached = sessionResumeFences.get(session)
  const generation = typeof dbGeneration === 'number' ? dbGeneration : cached?.generation

  if (generation === undefined) return undefined

  return cached?.generation === generation && cached.reservationToken
    ? { generation, reservationToken: cached.reservationToken }
    : { generation }
}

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
