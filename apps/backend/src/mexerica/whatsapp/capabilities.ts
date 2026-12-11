import { REPLY_LIMITS } from './reply-limits'
import {
  DEFAULT_RETENTION_DAYS,
  DEFAULT_SETTINGS,
  INTERVAL_MINUTES,
  POWERS,
  RETENTION_DAYS,
  RISK_NOTICE_VERSION,
  SEND_MODES,
  WAKE_MODES,
} from './settings'

import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'

export type WhatsappCapabilities = {
  version: 1
  official: false
  riskNoticeVersion: number
  pairing: ('qr' | 'code')[]
  wake: readonly string[]
  power: readonly string[]
  sendModes: readonly string[]
  intervalMinutes: { min: number; max: number }
  defaults: typeof DEFAULT_SETTINGS
  /** DELETE answers with `result`, and takes `?local=true` to turn a number off without the bridge. */
  disconnect: { result: true; local: true }
  /**
   * The bot's inbox routes (`/contacts`), and how long its messages may be kept. `sent`: the
   * bot's own replies are kept too, and messages say who wrote them (`by`). `stored`: received
   * audio and video are saved in the bot's own storage, and a message says where.
   */
  inbox: {
    retentionDays: readonly number[]
    defaultRetentionDays: number
    sent: true
    stored?: true
    /**
     * Recent history is imported from the phone, and the settings take `botReadsHistory`: the
     * bot's tools see that history only when it is on.
     */
    history: true
    /** `/contacts/:contactId/picture` answers a contact's profile picture, or none. */
    pictures: true
  }
  /** The bot reads and answers its WhatsApp through tools, at the pace in `replyLimits`. */
  botTools: { replyLimits: typeof REPLY_LIMITS }
  /**
   * Where the bridge runs (MEP-397): `host` when this server routes pairing and notices to
   * the bridge component on the bot's own computer — the session and the message content
   * stay there, and this server keeps only notices. Absent on an older server.
   */
  host?: true
}

/** Whether this server can hold WhatsApp numbers: on, and ready in the mode it runs. */
export function whatsappReady(settings: MexericaWhatsappSettings): boolean {
  if (!settings.enabled) return false
  // Host mode needs no bridge token or session key: the session lives on the bot computer.
  if (settings.host) return true

  return Boolean(settings.bridgeToken) && Boolean(settings.sessionKey)
}

/**
 * The offer the apps read before showing anything. Absent when the area is off, so an app sees
 * the same answer as from a server that predates WhatsApp. Lists only grow within version 1.
 */
export function whatsappCapabilities(
  settings: MexericaWhatsappSettings,
  options: { stored?: boolean } = {},
): WhatsappCapabilities | undefined {
  if (!whatsappReady(settings)) return undefined

  return {
    version: 1,
    official: false,
    riskNoticeVersion: RISK_NOTICE_VERSION,
    pairing: ['qr', 'code'],
    wake: WAKE_MODES,
    power: POWERS,
    sendModes: SEND_MODES,
    intervalMinutes: { min: INTERVAL_MINUTES.min, max: INTERVAL_MINUTES.max },
    defaults: DEFAULT_SETTINGS,
    disconnect: { result: true, local: true },
    inbox: {
      retentionDays: RETENTION_DAYS,
      defaultRetentionDays: DEFAULT_RETENTION_DAYS,
      sent: true,
      history: true,
      pictures: true,
      ...(options.stored ? { stored: true as const } : {}),
    },
    botTools: { replyLimits: REPLY_LIMITS },
    ...(settings.host ? { host: true as const } : {}),
  }
}
