import { readSettings, retentionOf } from './settings'

import type { BridgeEvents } from './bridge-client'
import type { Inbox } from './inbox'
import type { WhatsappNumber } from './numbers'

const CHAT = /^[0-9A-Za-z.:_-]{1,96}@(s\.whatsapp\.net|g\.us|lid)$/
const MESSAGE_ID = /^[0-9A-Za-z_-]{1,128}$/

/**
 * Whether a message the bridge heard enters the bot's inbox: only for a linked number, from the
 * attempt that holds it now, and from a group only when the owner let the bot answer groups. An
 * event without its attempt (a bridge older than the inbox) never enters: it could belong to the
 * number linked before.
 */
export function admitsMessage(
  number: WhatsappNumber | null,
  event: BridgeEvents['message.received'],
): number is WhatsappNumber {
  if (number?.state !== 'connected' && number?.state !== 'reconnecting') return false
  if (event.generation !== number.generation) return false
  if (!CHAT.test(event.chat) || !MESSAGE_ID.test(event.id)) return false
  if (event.group !== event.chat.endsWith('@g.us')) return false

  return !event.group || readSettings(number.settings).power === 'reply-groups'
}

export type IntakeDeps = {
  numbers: { get(botId: string): Promise<WhatsappNumber | null> }
  inbox: Pick<Inbox, 'receive'>
  now?: () => Date
}

/** Stores one received message when admitted; true only on the copy that stored it first. */
export async function receiveMessage(
  deps: IntakeDeps,
  event: BridgeEvents['message.received'],
): Promise<boolean> {
  const number = await deps.numbers.get(event.account)

  if (!admitsMessage(number, event)) return false

  const stillLive = async () => admitsMessage(await deps.numbers.get(event.account), event)

  return deps.inbox.receive(number.botId, event, (deps.now ?? (() => new Date()))(), stillLive)
}

/** The bridge listener that feeds the inbox; it drops everything when there is no inbox. */
export function intakeOf(deps: Omit<IntakeDeps, 'inbox'> & { inbox?: IntakeDeps['inbox'] }) {
  return (event: BridgeEvents['message.received']) => {
    const { inbox } = deps

    if (inbox) void receiveMessage({ ...deps, inbox }, event).catch(() => {})
  }
}

/** Deletes what passed the number's retention; part of the sweep, whose other checks still run. */
export async function expireInbox(
  deps: { inbox?: Pick<Inbox, 'expire'> },
  number: WhatsappNumber,
  now: Date,
): Promise<void> {
  await deps.inbox?.expire(number.botId, retentionOf(number), now).catch(() => {})
}
