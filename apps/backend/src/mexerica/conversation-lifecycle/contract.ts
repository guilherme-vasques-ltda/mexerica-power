// Fixed contract between server and app for the conversation lifecycle (MEP-1385).

export const CONVERSATION_LIFECYCLE_STATES = ['active', 'settled', 'snoozed'] as const

export type ConversationLifecycleState = (typeof CONVERSATION_LIFECYCLE_STATES)[number]

export const CONVERSATION_WAKE_REASONS = ['approval', 'question', 'failed'] as const

export type ConversationWakeReason = (typeof CONVERSATION_WAKE_REASONS)[number]

/** Limits of a snooze, in milliseconds: anything later is refused. */
export const MAX_CONVERSATION_SNOOZE_MS = 365 * 24 * 60 * 60 * 1000

/** What one viewer sees of a conversation's lifecycle; always present in new servers. */
export type ConversationLifecycle = {
  settledAt: string | null
  snoozedUntil: string | null
  wokeReason: ConversationWakeReason | null
  automaticCompletion?: { completedAt: string | null; never: boolean }
}

export type ConversationActiveAutomations = {
  loops: number
  triggers: number
}
