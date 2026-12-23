import { readSettings, retentionOf } from './settings'

import type { BridgeClient, BridgeEvents } from './bridge-client'
import type { Inbox } from './inbox'
import type { WhatsappNumber } from './numbers'
import type { Suspension } from './suspension'

const CHAT = /^[0-9A-Za-z.:_-]{1,96}@(s\.whatsapp\.net|g\.us|lid)$/
const MESSAGE_ID = /^[0-9A-Za-z_-]{1,128}$/
const DAY_MS = 86_400_000

/** Whether groups enter the inbox of a bot that may not answer them (only read there). */
export type GroupRule = { keepGroups?: boolean }

/**
 * Why a message the bridge heard stays out of the bot's inbox, or null when it enters: only for a
 * linked number, from the attempt that holds it now, and from a group when the owner let the bot
 * answer groups or this server keeps groups to read. History may also land while the pairing
 * that brought it still closes. An event without its attempt (a bridge older than the inbox)
 * never enters: it could belong to the number linked before.
 */
export function refusalOf(
  number: WhatsappNumber | null,
  event: BridgeEvents['message.received'],
  { keepGroups = false }: GroupRule = {},
  history = false,
): string | null {
  const linked = ['connected', 'reconnecting', ...(history ? ['pairing'] : [])]

  if (!number || !linked.includes(number.state)) return 'not_linked'
  if (event.generation !== number.generation) return 'other_attempt'
  if (!CHAT.test(event.chat)) return 'bad_chat'
  if (!MESSAGE_ID.test(event.id)) return 'bad_id'
  if (event.group !== event.chat.endsWith('@g.us')) return 'bad_chat'
  if (event.group && !keepGroups && readSettings(number.settings).power !== 'reply-groups') {
    return 'group_off'
  }

  return null
}

export function admitsMessage(
  number: WhatsappNumber | null,
  event: BridgeEvents['message.received'],
  rule: GroupRule = {},
): number is WhatsappNumber {
  return refusalOf(number, event, rule) === null
}

export type IntakeDeps = GroupRule & {
  numbers: { get(botId: string): Promise<WhatsappNumber | null> }
  inbox: Pick<Inbox, 'receive'>
  /** True while the plugin platform has this number switched off; nothing then enters. */
  suspended?: Suspension
  now?: () => Date
  log?: (event: string, fields?: Record<string, unknown>) => void
  /** Queues a stored audio or video to be transcribed when its owner turned that on. */
  transcribe?: (number: WhatsappNumber, event: BridgeEvents['message.received']) => Promise<void>
  /** Saves a stored audio or video in the bot's own storage, when that is on. */
  store?: (number: WhatsappNumber, event: BridgeEvents['message.received']) => Promise<void>
}

/**
 * Stores one received message when admitted; true only on the copy that stored it first. History
 * (`history`) is kept as already read and never wakes the bot nor fetches its media, whatever
 * the owner allows the bot to read; nor does a group the bot may not answer. What is
 * older than the number's retention stays out.
 */
export async function receiveMessage(
  deps: IntakeDeps,
  event: BridgeEvents['message.received'],
  history = false,
): Promise<boolean> {
  const number = await deps.numbers.get(event.account)
  const refusal = refusalOf(number, event, deps, history)

  if (refusal || !number) {
    deps.log?.('whatsapp.intake_refused', { reason: refusal })

    return false
  }
  if (await deps.suspended?.(number)) {
    deps.log?.('whatsapp.intake_refused', { reason: 'suspended' })

    return false
  }
  const now = (deps.now ?? (() => new Date()))()

  if (history && event.timestamp * 1000 < now.getTime() - retentionOf(number) * DAY_MS) {
    return false
  }
  const stillLive = async () => {
    const current = await deps.numbers.get(event.account)

    return (
      refusalOf(current, event, deps, history) === null &&
      !(current && (await deps.suspended?.(current)))
    )
  }
  const { wake: mode, power } = readSettings(number.settings)
  const groupAllowed = !event.group || power === 'reply-groups'
  const wakes = !history && mode !== 'on-demand' && power !== 'view' && groupAllowed

  const stored = await deps.inbox.receive(number.botId, event, now, {
    stillLive,
    generation: number.generation,
    ...(history ? { history: true as const } : {}),
    ...(wakes
      ? { wake: { generation: number.generation, mode, replyTo: number.replyTo ?? [] } }
      : {}),
  })

  if (stored && !history) await takeMedia(deps, number, event)

  return stored
}

/**
 * Transcribes and saves the media of one message just stored, as its owner chose. Media of a chat
 * the bot may not read is never fetched, transcribed or saved to its storage.
 */
export async function takeMedia(
  deps: Pick<IntakeDeps, 'transcribe' | 'store'>,
  number: WhatsappNumber,
  event: BridgeEvents['message.received'],
): Promise<void> {
  const groupAllowed = !event.group || readSettings(number.settings).power === 'reply-groups'

  if (!groupAllowed || !event.media || event.fromMe) return
  await Promise.all([
    deps.transcribe?.(number, event).catch(() => {}),
    deps.store?.(number, event).catch(() => {}),
  ])
}

/** A failure's fixed name for the log: an error code or class, never its message. */
export function reasonOf(error: unknown): string {
  const code = (error as { code?: unknown })?.code

  if (typeof code === 'string' && /^[a-z_]{1,40}$/.test(code)) return code
  if (typeof code === 'number') return `code_${code}`

  return error instanceof Error ? error.name : 'unknown'
}

type ListenerDeps = Omit<IntakeDeps, 'inbox'> & { inbox?: IntakeDeps['inbox'] }

function take(deps: ListenerDeps, event: BridgeEvents['message.received'], history: boolean) {
  const { inbox } = deps

  if (!inbox) return Promise.resolve()

  return receiveMessage({ ...deps, inbox }, event, history).then(
    () => undefined,
    (error: unknown) => deps.log?.('whatsapp.intake_failed', { reason: reasonOf(error) }),
  )
}

/** The bridge listener that feeds the inbox; it drops everything when there is no inbox. */
export function intakeOf(deps: ListenerDeps) {
  return (event: BridgeEvents['message.received']) => void take(deps, event, false)
}

/** Feeds the inbox from the bridge: live messages, and history (from a bridge that sends it). */
export function listenInbox(client: Pick<BridgeClient, 'on'>, deps: ListenerDeps): void {
  client.on('message.received', intakeOf(deps))
  client.on('message.history', historyIntakeOf(deps))
}

/** The listener for history, which arrives in bursts after a pairing: one message at a time. */
export function historyIntakeOf(deps: ListenerDeps) {
  let backlog = Promise.resolve()

  return (event: BridgeEvents['message.received']) => {
    backlog = backlog.then(() => take(deps, event, true))
  }
}

/**
 * The sweep's inbox upkeep, run once per sweep even with no number left: finishes deleting retired
 * inboxes, then applies each number's retention, unless `retention` gives none. A failure never
 * stops the rest of the sweep.
 */
export async function sweepInbox(
  deps: {
    numbers: { all(): AsyncIterable<WhatsappNumber> }
    inbox?: Pick<Inbox, 'expire' | 'cleanRetired'>
  },
  now: Date,
  retention: (number: WhatsappNumber) => number | null = retentionOf,
): Promise<void> {
  const { inbox } = deps

  if (!inbox) return
  await inbox.cleanRetired(now).catch(() => {})
  for await (const number of deps.numbers.all()) {
    const days = retention(number)

    if (days !== null) await inbox.expire(number.botId, days, now).catch(() => {})
  }
}
