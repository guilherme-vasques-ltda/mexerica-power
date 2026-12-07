import { inboxContacts } from './inbox-docs'
import { inboxFloors } from './inbox-life'

import type { ObjectId } from 'mongodb'

/** Remembers that the owner cleared the bot's inbox now: history from before never comes back. */
export async function markWiped(botId: string, now: Date): Promise<void> {
  await inboxFloors().updateOne({ _id: botId }, { $max: { wipedAt: now } }, { upsert: true })
}

/** Whether history sent at `at` is from before the owner last cleared the bot's inbox. */
export async function historyRefused(botId: string, at: Date): Promise<boolean> {
  const wipedAt = (await inboxFloors().findOne({ _id: botId }))?.wipedAt

  return Boolean(wipedAt && at.getTime() <= wipedAt.getTime())
}

/** History counts as read: the contact's read mark moves up to it, never back. */
export async function markHistoryRead(contactId: ObjectId, at: Date): Promise<void> {
  await inboxContacts().updateOne({ _id: contactId }, { $max: { readAt: at } })
}
