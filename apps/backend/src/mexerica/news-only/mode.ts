// MEP-1768: "tell me only when there is news", one switch per automation. Absent means `always`.
import { AppError } from '@/lib/errors'

import type { ConversationTriggerRunKind } from '@/lib/agent/conversation-trigger-run'

export const NOTIFY_MODES = ['always', 'news'] as const

export type NotifyMode = (typeof NOTIFY_MODES)[number]

export function parseNotifyMode(value: unknown): NotifyMode | undefined {
  if (value === undefined) return undefined
  if (!NOTIFY_MODES.includes(value as NotifyMode))
    throw new AppError(400, 'invalid_request', "notifyMode must be 'always' or 'news'")

  return value as NotifyMode
}

/** How one run of a `news` automation ended. */
export type NewsRunResult = 'news' | 'no-news' | 'failed'

/** `id` is the fire's message, one per fire; no `result` while it runs or when nobody could tell. */
export type NewsRun = {
  id: string
  at: Date
  kind?: ConversationTriggerRunKind
  result?: NewsRunResult
  /** Why there was no news, in the agent's words. The owner's alone to read. */
  reason?: string
  /** First confirmed in-app post from this run. Never serialized directly. */
  receiptChannelId?: string
}

/** Runs kept per automation, the latest ones. */
export const MAX_NEWS_RUNS = 20
