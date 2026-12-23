import { z } from 'zod'

import { replyLimitsBody } from './reply-limits'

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
}

export const DEFAULT_SETTINGS: WhatsappSettings = {
  wake: 'on-demand',
  intervalMinutes: INTERVAL_MINUTES.default,
  power: 'view',
  sendMode: 'ask',
}

/**
 * Kept beside the settings, not in them: a server from before the inbox reads the settings with
 * a strict schema and would take an unknown field as a reason to fall back to every default.
 */
export const DEFAULT_RETENTION_DAYS: RetentionDays = 30

type Kept = { retentionDays?: number | null } | null | undefined

/** The days the owner picked, or null while they picked none. */
export function chosenRetentionOf(number: Kept): RetentionDays | null {
  const days = number?.retentionDays

  return (RETENTION_DAYS as readonly number[]).includes(days ?? 0) ? (days as RetentionDays) : null
}

export function retentionOf(number: Kept): RetentionDays {
  return chosenRetentionOf(number) ?? DEFAULT_RETENTION_DAYS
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
    replyLimits: replyLimitsBody.optional(),
    botReadsHistory: z.boolean().optional(),
  })
  .strict()

/** What the owner may change at once; each sits on its own path of the number. */
export type NumberChoices = {
  settings?: object
  replyLimits?: object
  retentionDays?: number
  botReadsHistory?: boolean
}

/** Saved settings, each missing or invalid value read as its default; unknown fields are ignored. */
export function readSettings(stored: Partial<Record<string, unknown>> | undefined) {
  const shape = settingsBody.shape
  const value: Partial<WhatsappSettings> = {}

  for (const name of Object.keys(DEFAULT_SETTINGS) as (keyof WhatsappSettings)[]) {
    const parsed = shape[name].safeParse(stored?.[name])

    if (parsed.success && parsed.data !== undefined) Object.assign(value, { [name]: parsed.data })
  }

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
