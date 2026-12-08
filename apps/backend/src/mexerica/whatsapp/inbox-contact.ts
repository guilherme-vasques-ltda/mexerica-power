import { ObjectId } from 'mongodb'

import { contactContext, contactKey, inboxContacts, isDuplicate } from './inbox-docs'
import { sealSessionValue } from './session-crypto'

import type { ContactDoc, ContactSecret, InboxIncoming } from './inbox-docs'
import type { LiveInbox } from './inbox-life'
import type { SessionSealKeys } from './session-crypto'

/**
 * The chat's contact, created on first sight and touched now, before its message is stored:
 * retention never deletes a contact a message is arriving for. The hash never changes for the
 * life of the inbox, so every server copy finds the same contact.
 */
export async function contactOf(
  keys: SessionSealKeys,
  botId: string,
  inbox: LiveInbox,
  message: InboxIncoming,
  at: Date,
  history?: true,
): Promise<ContactDoc> {
  const key = contactKey(inbox.key, message.chat)
  const _id = new ObjectId()
  const now = new Date()
  const upsert = () =>
    inboxContacts().findOneAndUpdate(
      { inboxId: inbox.id, key },
      {
        // History never moves a contact the bot may already see; it orders only its own ones.
        ...(history ? {} : { $max: { lastAt: at } }),
        $set: { touchedAt: now, ...(history ? {} : { historyOnly: false }) },
        $setOnInsert: {
          ...(history ? { historyOnly: true, lastAt: at } : {}),
          _id,
          botId,
          sealed: sealSessionValue(
            keys,
            contactContext(botId, _id),
            JSON.stringify({ chat: message.chat } satisfies ContactSecret),
          ),
          group: message.group,
          marked: false,
          readAt: null,
          createdAt: now,
        },
      },
      { upsert: true, returnDocument: 'after' },
    )
  const doc = await upsert().catch(async (error: unknown) => {
    if (isDuplicate(error)) return upsert()
    throw error
  })

  if (!doc) throw new Error('contact not stored')
  if (history && doc.historyOnly) {
    await inboxContacts().updateOne({ _id: doc._id, historyOnly: true }, { $max: { lastAt: at } })
  }

  return doc
}
