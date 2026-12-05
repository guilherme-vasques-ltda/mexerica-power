import { z } from 'zod'

/**
 * The pace the bot's WhatsApp replies keep, which the person sets per bot. The send tool applies
 * it: it waits a short while, or refuses with when to try again. What to answer is the bot's.
 * - `delaySeconds`: time since the contact's last message before a reply goes out;
 * - `perMinute`: replies in any rolling minute;
 * - `contactGapSeconds`: least time between two replies to the same chat;
 * - `anyGapSeconds`: least time between two replies to any chat.
 */
export const REPLY_LIMITS = {
  delaySeconds: { min: 0, max: 600, default: 20 },
  perMinute: { min: 1, max: 20, default: 3 },
  contactGapSeconds: { min: 0, max: 3600, default: 30 },
  anyGapSeconds: { min: 0, max: 600, default: 10 },
} as const

export type ReplyLimits = Record<keyof typeof REPLY_LIMITS, number>

const NAMES = Object.keys(REPLY_LIMITS) as (keyof ReplyLimits)[]

export const DEFAULT_REPLY_LIMITS = Object.fromEntries(
  NAMES.map((name) => [name, REPLY_LIMITS[name].default]),
) as ReplyLimits

const limit = (name: keyof ReplyLimits) =>
  z.number().int().min(REPLY_LIMITS[name].min).max(REPLY_LIMITS[name].max).optional()

export const replyLimitsBody = z
  .object({
    delaySeconds: limit('delaySeconds'),
    perMinute: limit('perMinute'),
    contactGapSeconds: limit('contactGapSeconds'),
    anyGapSeconds: limit('anyGapSeconds'),
  })
  .strict()

/**
 * Kept beside the settings, like `retentionDays`: a server from before it reads the settings
 * strictly. Each missing or invalid value reads as its default.
 */
export function replyLimitsOf(number: { replyLimits?: unknown } | null | undefined): ReplyLimits {
  const stored = (number?.replyLimits ?? {}) as Record<string, unknown>
  const shape = replyLimitsBody.shape

  return Object.fromEntries(
    NAMES.map((name) => {
      const parsed = shape[name].safeParse(stored[name])

      return [
        name,
        parsed.success && parsed.data !== undefined ? parsed.data : DEFAULT_REPLY_LIMITS[name],
      ]
    }),
  ) as ReplyLimits
}
