export type ConversationLifecycleWokeReason = 'approval' | 'question' | 'failed'

export type TaskCompletionStatus = { completedAt: string | null; never: boolean }

/** Per-user state of a conversation, as the list row and the conversation view announce it. */
export type ConversationLifecycle = {
  settledAt: string | null
  snoozedUntil: string | null
  wokeReason: ConversationLifecycleWokeReason | null
  automaticCompletion?: TaskCompletionStatus
}

export type ConversationLifecycleFilter = 'active' | 'settled' | 'snoozed'

export type ConversationLifecycleChange =
  { state: 'active' } | { state: 'settled' } | { state: 'snoozed'; until: string }

export type ConversationLifecycleResponse = {
  lifecycle: ConversationLifecycle
}

export type ConversationActiveAutomations = {
  loops: number
  triggers: number
}

export type ConversationLifecycleStatus = ConversationLifecycleResponse & {
  activeAutomations: ConversationActiveAutomations
}

export const EMPTY_LIFECYCLE: ConversationLifecycle = {
  settledAt: null,
  snoozedUntil: null,
  wokeReason: null,
}

/** Which list filter a conversation belongs to for the viewer. */
export function lifecycleFilterOf(lifecycle: ConversationLifecycle): ConversationLifecycleFilter {
  if (lifecycle.settledAt) return 'settled'
  if (lifecycle.snoozedUntil) return 'snoozed'

  return 'active'
}

/** A task without lifecycle (another source or an older server) counts as active. */
export function matchesLifecycle(
  lifecycle: ConversationLifecycle | undefined,
  filter: ConversationLifecycleFilter,
): boolean {
  if (!lifecycle) return filter === 'active'

  return lifecycleFilterOf(lifecycle) === filter
}
