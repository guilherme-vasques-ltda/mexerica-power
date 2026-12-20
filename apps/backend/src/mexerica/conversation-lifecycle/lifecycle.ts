import { CONVERSATION_LIFECYCLE_STATES, MAX_CONVERSATION_SNOOZE_MS } from './contract'

import type {
  ConversationLifecycle,
  ConversationLifecycleState,
  ConversationWakeReason,
} from './contract'
import type { TaskCompletionFields } from '@/mexerica/task-completion/policy'

export type MemberLifecycleFields = TaskCompletionFields & {
  memberSettledAt?: Record<string, Date>
  memberSnoozedUntil?: Record<string, Date>
  memberSnoozeWoke?: Record<string, { reason: ConversationWakeReason; at: Date }>
}

export type PlannedLifecycleUpdate =
  { state: 'active' } | { state: 'settled' } | { state: 'snoozed'; until: Date }

export class ConversationLifecycleInputError extends Error {}

/** What one viewer sees: their own settled mark, a future snooze, and an early wake. */
export function lifecycleOf(
  conversation: MemberLifecycleFields | null | undefined,
  userId: string,
  now = new Date(),
): ConversationLifecycle {
  const settled = conversation?.memberSettledAt?.[userId]
  const snoozed = conversation?.memberSnoozedUntil?.[userId]
  const woke = conversation?.memberSnoozeWoke?.[userId]
  const snoozedActive = snoozed && snoozed.getTime() > now.getTime() ? snoozed : null

  return {
    settledAt: settled ? settled.toISOString() : null,
    snoozedUntil: snoozedActive ? snoozedActive.toISOString() : null,
    wokeReason: woke?.reason ?? null,
  }
}

export function hasUserLifecycle(
  conversation: MemberLifecycleFields | null | undefined,
  userId: string,
): boolean {
  return Boolean(
    conversation?.memberSettledAt?.[userId] ||
    conversation?.memberSnoozedUntil?.[userId] ||
    conversation?.memberSnoozeWoke?.[userId] ||
    conversation?.taskCompletion?.members.includes(userId),
  )
}

export function hasAnyLifecycle(conversation: MemberLifecycleFields | null | undefined): boolean {
  return Boolean(
    Object.keys(conversation?.memberSettledAt ?? {}).length ||
    Object.keys(conversation?.memberSnoozedUntil ?? {}).length ||
    conversation?.taskCompletion?.members.length,
  )
}

export function isLifecycleState(value: unknown): value is ConversationLifecycleState {
  return (
    typeof value === 'string' &&
    (CONVERSATION_LIFECYCLE_STATES as readonly string[]).includes(value)
  )
}

/** Validates the PUT body; throws `ConversationLifecycleInputError` on anything invalid. */
export function planLifecycleUpdate(input: unknown, now = new Date()): PlannedLifecycleUpdate {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new ConversationLifecycleInputError('body must be a JSON object')
  const { state, until } = input as { state?: unknown; until?: unknown }

  if (!isLifecycleState(state))
    throw new ConversationLifecycleInputError("state must be 'active', 'settled' or 'snoozed'")
  if (state !== 'snoozed') return { state }
  if (typeof until !== 'string' || !until.trim())
    throw new ConversationLifecycleInputError('until must be an ISO date string')

  const at = Date.parse(until)

  if (!Number.isFinite(at)) throw new ConversationLifecycleInputError('until must be an ISO date')
  if (at <= now.getTime()) throw new ConversationLifecycleInputError('until must be in the future')
  if (at - now.getTime() > MAX_CONVERSATION_SNOOZE_MS)
    throw new ConversationLifecycleInputError('until must be at most one year away')

  return { state, until: new Date(at) }
}
