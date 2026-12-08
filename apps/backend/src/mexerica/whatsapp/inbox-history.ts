import { inboxFloors } from './inbox-life'
import { readSettings } from './settings'

import type { ContactDoc, MessageDoc } from './inbox-docs'
import type { WhatsappNumber } from './numbers'
import type { Filter } from 'mongodb'

/**
 * What of the inbox the bot itself may read; the owner's own screens see everything. History
 * imported from the phone only when the owner allowed it, and groups only with the power to
 * answer them.
 */
export type BotView = { history: boolean; groups: boolean }

export function botViewOf(number: Pick<WhatsappNumber, 'settings' | 'botReadsHistory'>): BotView {
  return {
    history: number.botReadsHistory === true,
    groups: readSettings(number.settings).power === 'reply-groups',
  }
}

/**
 * What one read of the inbox may show. History sent before the owner last cleared the inbox is
 * never shown, even in the moment a racing import wrote it and has not taken it back yet.
 */
export type ReadScope = {
  contact: Filter<ContactDoc>
  message: Filter<MessageDoc>
  /** Whether a name the phone's history gave a contact may be shown. */
  historyNames: boolean
}

export async function readScope(botId: string, view?: BotView): Promise<ReadScope> {
  const wipedAt = (await inboxFloors().findOne({ _id: botId }))?.wipedAt
  const hideHistory = view !== undefined && !view.history

  return {
    contact: {
      ...(view && !view.groups ? { group: false } : {}),
      ...(hideHistory ? { historyOnly: { $ne: true } } : {}),
      ...(wipedAt ? { $nor: [{ historyOnly: true, lastAt: { $lte: wipedAt } }] } : {}),
    },
    message: {
      ...(hideHistory ? { history: { $ne: true } } : {}),
      ...(wipedAt ? { $nor: [{ history: true, at: { $lte: wipedAt } }] } : {}),
    },
    historyNames: !hideHistory,
  }
}

/** Remembers that the owner cleared the bot's inbox now: nothing sent before comes back. */
export async function markWiped(botId: string, now: Date): Promise<void> {
  await inboxFloors().updateOne({ _id: botId }, { $max: { wipedAt: now } }, { upsert: true })
}

/**
 * Whether a message sent at `at` is from before the owner last cleared the bot's inbox. The
 * mark is per bot, not per link, so it holds when the number is linked again too.
 */
export async function wipedBefore(botId: string, at: Date): Promise<boolean> {
  const wipedAt = (await inboxFloors().findOne({ _id: botId }))?.wipedAt

  return Boolean(wipedAt && at.getTime() <= wipedAt.getTime())
}
