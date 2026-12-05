// Who the bot may answer on its own lives on the number itself, next to `policyRev`, so a reply
// reads all it needs in one read and a change of it is one atomic write. The contact's `marked`
// in the inbox mirrors it, and a reply needs both: when they differ, nothing is sent. There is
// no copy from older inboxes: the area was never on, so the list starts with the first marking.
import { whatsappNumberCollection } from './numbers'

export type ReplyList = {
  /** Lets the bot answer this contact. */
  add(botId: string, contactId: string): Promise<void>
  /** Stops it; run before the inbox mirrors it or deletes the conversation. */
  remove(botId: string, contactId: string): Promise<void>
  /** Nobody left; run before the whole inbox is deleted. */
  clear(botId: string): Promise<void>
}

export function mongoReplyList(): ReplyList {
  const numbers = whatsappNumberCollection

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
    async add(botId, contactId) {
      await change(botId, { $addToSet: { replyTo: contactId } })
    },
    async remove(botId, contactId) {
      await change(botId, { $pull: { replyTo: contactId } })
    },
    async clear(botId) {
      await change(botId, { $set: { replyTo: [] } })
    },
  }
}
