// Who the bot may answer on its own lives on the number itself, next to `policyRev`, so a reply
// reads all it needs in one read and a change of it is one atomic write. The contact's `marked`
// in the inbox only mirrors it for the screen; when they differ, the number wins.
import { inboxContacts } from './inbox-docs'
import { whatsappNumberCollection } from './numbers'

export type ReplyList = {
  /** Lets the bot answer this contact. */
  add(botId: string, contactId: string): Promise<void>
  /** Stops it; run before the inbox mirrors it or deletes the conversation. */
  remove(botId: string, contactId: string): Promise<void>
  /** Nobody left; run before the whole inbox is deleted. */
  clear(botId: string): Promise<void>
  /** Copies the marked contacts of an older server's inbox once, if the number has no list yet. */
  ensure(botId: string): Promise<void>
}

const MIGRATE_TRIES = 3

export function mongoReplyList(): ReplyList {
  const numbers = whatsappNumberCollection

  async function ensure(botId: string) {
    for (let tries = 0; tries < MIGRATE_TRIES; tries++) {
      const number = await numbers().findOne(
        { _id: botId },
        { projection: { replyTo: 1, policyRev: 1 } },
      )

      if (!number || number.replyTo) return
      const marked = await inboxContacts()
        .find({ botId, marked: true }, { projection: { _id: 1 } })
        .toArray()
      // Only if nothing changed who the bot may answer since the read: a change raises the rev.
      const { modifiedCount } = await numbers().updateOne(
        {
          _id: botId,
          replyTo: { $exists: false },
          policyRev: number.policyRev ?? { $exists: false },
        },
        { $set: { replyTo: marked.map((c) => c._id.toHexString()) }, $inc: { policyRev: 1 } },
      )

      if (modifiedCount) return
    }
  }

  const change = async (
    botId: string,
    update:
      | { $addToSet: { replyTo: string } }
      | { $pull: { replyTo: string } }
      | { $set: { replyTo: string[] } },
  ) => {
    await numbers().updateOne({ _id: botId }, { ...update, $inc: { policyRev: 1 } })
  }

  return {
    ensure,
    async add(botId, contactId) {
      await ensure(botId)
      await change(botId, { $addToSet: { replyTo: contactId } })
    },
    async remove(botId, contactId) {
      await ensure(botId)
      await change(botId, { $pull: { replyTo: contactId } })
    },
    async clear(botId) {
      await change(botId, { $set: { replyTo: [] } })
    },
  }
}
