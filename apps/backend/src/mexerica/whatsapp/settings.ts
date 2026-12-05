import { z } from 'zod'

/**
 * What a bot does with its WhatsApp number. The defaults are the cautious ones the owner asked
 * for: it wakes only when asked in the chat, only reads, and asks before sending. Marked
 * contacts, "ask before sending" and the pace limits apply on top of every choice.
 */
export const WAKE_MODES = ['on-demand', 'each-message', 'interval'] as const
export const POWERS = ['view', 'reply-direct', 'reply-groups'] as const
export const SEND_MODES = ['ask', 'auto'] as const

export type WakeMode = (typeof WAKE_MODES)[number]
export type Power = (typeof POWERS)[number]
export type SendMode = (typeof SEND_MODES)[number]

export const INTERVAL_MINUTES = { min: 15, max: 1440, default: 60 } as const
/** How long received messages stay in the bot's inbox; the old Mexerica offered the same three. */
export const RETENTION_DAYS = [7, 30, 90] as const
export type RetentionDays = (typeof RETENTION_DAYS)[number]

export type WhatsappSettings = {
  wake: WakeMode
  intervalMinutes: number
  power: Power
  sendMode: SendMode
  retentionDays: RetentionDays
}

export const DEFAULT_SETTINGS: WhatsappSettings = {
  wake: 'on-demand',
  intervalMinutes: INTERVAL_MINUTES.default,
  power: 'view',
  sendMode: 'ask',
  retentionDays: 30,
}

export const settingsBody = z
  .object({
    wake: z.enum(WAKE_MODES).optional(),
    intervalMinutes: z
      .number()
      .int()
      .min(INTERVAL_MINUTES.min)
      .max(INTERVAL_MINUTES.max)
      .optional(),
    power: z.enum(POWERS).optional(),
    sendMode: z.enum(SEND_MODES).optional(),
    retentionDays: z.union([z.literal(7), z.literal(30), z.literal(90)]).optional(),
  })
  .strict()

/** Saved settings with any missing or unknown value read as its default. */
export function readSettings(stored: Partial<Record<keyof WhatsappSettings, unknown>> | undefined) {
  const parsed = settingsBody.partial().safeParse(stored ?? {})
  const value = parsed.success ? parsed.data : {}

  return { ...DEFAULT_SETTINGS, ...value } satisfies WhatsappSettings
}

/**
 * The text the person accepts before the first QR. A new version asks again before the next
 * pairing. The apps show their own translation of this version.
 */
export const RISK_NOTICE_VERSION = 1

/** "+55 •• ••••-••50": country code and the last two digits only. */
export function maskNumber(jid: string | undefined): string | null {
  const digits = jid?.split('@')[0]?.split(':')[0]?.replace(/\D/g, '') ?? ''

  if (digits.length < 8) return null
  const country = digits.length > 11 ? digits.slice(0, digits.length - 11) : digits.slice(0, 2)

  return `+${country} •• ••••-••${digits.slice(-2)}`
}
