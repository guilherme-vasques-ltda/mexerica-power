import { inboxContacts } from './inbox-docs'
import { inboxFloors } from './inbox-life'
import { readSettings } from './settings'

import type { ContactDoc, MessageDoc } from './inbox-docs'
import type { WhatsappNumber } from './numbers'
import type { Filter, ObjectId } from 'mongodb'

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

export function contactScope(view?: BotView): Filter<ContactDoc> {
  return {
    ...(view && !view.groups ? { group: false } : {}),
    ...(view && !view.history ? { historyOnly: { $ne: true } } : {}),
  }
}

export function messageScope(view?: BotView): Filter<MessageDoc> {
  return view && !view.history ? { history: { $ne: true } } : {}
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

/** History counts as read: the contact's read mark moves up to it, never back. */
export async function markHistoryRead(contactId: ObjectId, at: Date): Promise<void> {
  await inboxContacts().updateOne({ _id: contactId }, { $max: { readAt: at } })
}
