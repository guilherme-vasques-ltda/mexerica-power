/**
 * What the server's WhatsApp-by-bot area says, read defensively: an older server, the area off or
 * any shape this app does not know turns the whole screen off.
 */

/** The only offer this app knows how to draw; lists only grow within it. */
export const WHATSAPP_VERSION = 1
/** The risk notice this app has text for; a newer one asks the person to update the app. */
export const KNOWN_RISK_NOTICE = 1

export const WAKE_MODES = ['on-demand', 'each-message', 'interval'] as const
export const POWERS = ['view', 'reply-direct', 'reply-groups'] as const
export const SEND_MODES = ['ask', 'auto'] as const
export const NUMBER_STATES = [
  'off',
  'pairing',
  'connected',
  'reconnecting',
  'needs-reconnect',
] as const
export const TURN_REFUSALS = [
  'bot_gone',
  'runtime_unpinned',
  'runtime_unavailable',
  'runtime_device',
  'runtime_not_claude',
  'runtime_transport',
  'runtime_signed_out',
  'runtime_outdated',
] as const
export const TRANSCRIPTION_MEDIA = ['audio', 'video'] as const
export const TRANSCRIPTION_CONTACTS = ['marked', 'all'] as const

export type WakeMode = (typeof WAKE_MODES)[number]
export type Power = (typeof POWERS)[number]
export type SendMode = (typeof SEND_MODES)[number]
export type NumberState = (typeof NUMBER_STATES)[number]
/** `unknown`: a reason a newer server added; the app still says the bot could not answer. */
export type TurnRefusalReason = (typeof TURN_REFUSALS)[number] | 'unknown'
export type TranscriptionMedia = (typeof TRANSCRIPTION_MEDIA)[number]
export type TranscriptionContacts = (typeof TRANSCRIPTION_CONTACTS)[number]

export type WhatsappCapabilities = {
  riskNoticeVersion: number
  pairing: ('qr' | 'code')[]
  wake: WakeMode[]
  power: Power[]
  sendModes: SendMode[]
  intervalMinutes: { min: number; max: number }
  /** DELETE takes `?local=true` to turn a number off when WhatsApp cannot be reached. */
  disconnectLocal: boolean
  /** The server has the bot's contact routes (`inbox` in its offer). */
  contacts: boolean
  /** Received media are saved in the bot's own storage (`inbox.stored`): they can be seen here. */
  mediaStored: boolean
  /** History is imported from the phone, and the bot reads it only with `botReadsHistory`. */
  historyChoice: boolean
  /** How many days received messages may be kept; empty on a server without the choice. */
  retentionDays: number[]
  /** Contacts' profile pictures come from `/contacts/:id/picture` (`inbox.pictures`). */
  pictures: boolean
  /** From /agent/mexerica-transcription/capabilities; null hides the transcription block. */
  transcription: TranscriptionCapabilities | null
  /**
   * The bridge runs on the bot's own computer (MEP-397): the session and the message content
   * stay there; this server keeps notices only. Absent on an older server.
   */
  host?: true
}

export type TranscriptionCapabilities = {
  media: TranscriptionMedia[]
  contacts: TranscriptionContacts[]
}

export type WhatsappSettings = {
  wake: WakeMode
  intervalMinutes: number
  power: Power
  sendMode: SendMode
  botReadsHistory: boolean
  retentionDays: number
  /** False only when the server says the owner picked none yet, so none is applied. */
  retentionChosen: boolean
}

export type WhatsappNumber = {
  state: NumberState | 'unknown'
  maskedNumber: string | null
  pairedAt: string | null
  settings: Partial<WhatsappSettings>
  riskAccepted: boolean
  turnRefusal: { reason: TurnRefusalReason; at: string } | null
  /**
   * With the bridge on the bot's computer: whether that computer runs it now. Absent on an
   * older server, which leaves the screen as it was.
   */
  hostReady?: boolean
}

export type BotTranscription = {
  audio: boolean
  video: boolean
  contacts: TranscriptionContacts
  ready: boolean
  /** Saved here; WhatsApp has not confirmed it yet. */
  pending: boolean
}

/** `content-left`: unlinked, with something not deleted on the bot's computer. */
export type DisconnectResult = 'unlinked' | 'stopped' | 'forgotten' | 'already-off' | 'content-left'

export type PairingEvent =
  | { type: 'qr'; qr: string }
  | { type: 'state'; state: NumberState | 'unknown'; maskedNumber: string | null }
  | { type: 'closed' }

export const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const oneOf = <T extends string>(list: readonly T[], value: unknown): T | undefined =>
  list.find((entry) => entry === value)

const known = <T extends string>(list: readonly T[], value: unknown): T[] =>
  Array.isArray(value) ? list.filter((entry) => value.includes(entry)) : []

export const text = (value: unknown, max = 100) =>
  typeof value === 'string' && value.length <= max ? value : null

const whole = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null

const wholes = (value: unknown) =>
  Array.isArray(value) ? value.flatMap((entry) => whole(entry) ?? []) : []

/** The server's offer; null for an old server, the area off, or a version this app cannot draw. */
export function parseWhatsappCapabilities(
  value: unknown,
  transcription: TranscriptionCapabilities | null = null,
): WhatsappCapabilities | null {
  const body = record(value)
  const interval = record(body.intervalMinutes)
  const min = whole(interval.min)
  const max = whole(interval.max)
  const riskNoticeVersion = whole(body.riskNoticeVersion)

  if (body.version !== WHATSAPP_VERSION || !riskNoticeVersion || !min || !max || min > max)
    return null
  const pairing = known(['qr', 'code'] as const, body.pairing)

  if (!pairing.length) return null

  return {
    riskNoticeVersion,
    pairing,
    wake: known(WAKE_MODES, body.wake),
    power: known(POWERS, body.power),
    sendModes: known(SEND_MODES, body.sendModes),
    intervalMinutes: { min, max },
    disconnectLocal: record(body.disconnect).local === true,
    contacts: Boolean(body.inbox) && typeof body.inbox === 'object',
    mediaStored: record(body.inbox).stored === true,
    historyChoice: record(body.inbox).history === true,
    retentionDays: wholes(record(body.inbox).retentionDays),
    pictures: record(body.inbox).pictures === true,
    transcription,
    ...(body.host === true ? { host: true as const } : {}),
  }
}

/** `{}` (transcription off or an old server) and unknown versions are null. */
export function parseTranscriptionCapabilities(value: unknown): TranscriptionCapabilities | null {
  const body = record(record(value).transcription)
  const media = known(TRANSCRIPTION_MEDIA, body.media)

  if (body.version !== 1 || !media.length) return null

  return { media, contacts: known(TRANSCRIPTION_CONTACTS, body.contacts) }
}

function parseRefusal(value: unknown): WhatsappNumber['turnRefusal'] {
  const body = record(value)
  const at = text(body.at, 40)

  if (typeof body.reason !== 'string' || !at || Number.isNaN(Date.parse(at))) return null

  return { reason: oneOf(TURN_REFUSALS, body.reason) ?? 'unknown', at }
}

/** A bot's number as the server shows it; `turnRefusal` is absent on servers before it. */
export function parseWhatsappNumber(value: unknown): WhatsappNumber {
  const body = record(value)
  const settings = record(body.settings)
  const interval = whole(settings.intervalMinutes)

  return {
    state: oneOf(NUMBER_STATES, body.state) ?? 'unknown',
    maskedNumber: text(body.maskedNumber, 40),
    pairedAt: text(body.pairedAt, 40),
    settings: {
      wake: oneOf(WAKE_MODES, settings.wake),
      intervalMinutes: interval ?? undefined,
      power: oneOf(POWERS, settings.power),
      sendMode: oneOf(SEND_MODES, settings.sendMode),
      botReadsHistory: settings.botReadsHistory === true,
      retentionDays: whole(settings.retentionDays) ?? undefined,
      retentionChosen: settings.retentionChosen !== false,
    },
    riskAccepted: body.riskAccepted === true,
    turnRefusal: parseRefusal(body.turnRefusal),
    ...(typeof body.hostReady === 'boolean' ? { hostReady: body.hostReady } : {}),
  }
}

/** `{ transcription, ready }`, and `pending` when a PUT answered 202. */
export function parseTranscription(value: unknown): BotTranscription {
  const body = record(value)
  const settings = record(body.transcription)

  return {
    audio: settings.audio === true,
    video: settings.video === true,
    contacts: oneOf(TRANSCRIPTION_CONTACTS, settings.contacts) ?? 'marked',
    ready: body.ready === true,
    pending: body.pending === true,
  }
}

export function parseDisconnect(value: unknown): DisconnectResult {
  const { result, contentLeft } = record(value)

  if (contentLeft === true) return 'content-left'

  return oneOf(['unlinked', 'stopped', 'forgotten', 'already-off'] as const, result) ?? 'stopped'
}

/** One server-sent event of the pairing stream; anything else (a ping) is null. */
export function parsePairingEvent(event: string, data: string): PairingEvent | null {
  if (event === 'closed') return { type: 'closed' }
  let body: Record<string, unknown>

  try {
    body = record(JSON.parse(data))
  } catch {
    return null
  }
  if (event === 'qr') {
    const qr = text(body.qr, 4000)

    return qr ? { type: 'qr', qr } : null
  }
  if (event === 'state')
    return {
      type: 'state',
      state: oneOf(NUMBER_STATES, body.state) ?? 'unknown',
      maskedNumber: text(body.maskedNumber, 40),
    }

  return null
}

export const ID = /^[A-Za-z0-9_-]{1,64}$/u

/** The bot's path under the area; ids are checked so nothing else reaches the URL. */
export function botPath(teamId: string, botId: string, rest = '') {
  if (!ID.test(teamId) || !ID.test(botId)) throw new Error('Invalid bot')

  return `/mexerica-whatsapp/${teamId}/bots/${botId}${rest}`
}

export const isLinked = (number: WhatsappNumber | null | undefined) =>
  number?.state === 'connected' || number?.state === 'reconnecting'
