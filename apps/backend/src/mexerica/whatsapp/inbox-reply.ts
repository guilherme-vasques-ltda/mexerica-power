import { latestMessage } from './draft-context'
import {
  contactContext,
  inboxContacts,
  inboxMessages,
  messageContext,
  open,
  parseObjectId,
} from './inbox-docs'
import { readScope } from './inbox-history'
import { liveInbox } from './inbox-life'

import type { ContactSecret, MessageSecret } from './inbox-docs'
import type { BotView } from './inbox-history'
import type { SessionSealKeys } from './session-crypto'

/** What a reply to one of the bot's chats needs: never shown to the bot, only sent to the bridge. */
export type ReplyTarget = {
  contactId: string
  chat: string
  /** Host mode (MEP-397): the chat's notice key; the address never leaves the bot computer. */
  chatKey?: string
  group: boolean
  marked: boolean
  latest?: string
  /** When the contact last wrote, for the reply delay. */
  lastIn: Date | null
  quote?: { id: string; fromMe: boolean; participant?: string }
}

/**
 * The chat a reply goes to, from the bot's live inbox only, and the message it answers when
 * `inReplyTo` names one of that chat's. Null for another bot's contact, a bad id or a retired
 * inbox; `quote` is left out for a message not in this chat or not in `view`, the same as for
 * an id that names nothing, so the bot learns nothing of what it may not read.
 */
export async function replyTarget(
  keys: SessionSealKeys,
  botId: string,
  contactId: string,
  inReplyTo?: string,
  view?: BotView,
): Promise<ReplyTarget | null> {
  const _id = parseObjectId(contactId)
  const inbox = _id && (await liveInbox(keys, botId, false))
  const scope = await readScope(botId, view)
  const contact =
    inbox && (await inboxContacts().findOne({ _id, inboxId: inbox.id, botId, ...scope.contact }))
  const secret =
    contact && open<ContactSecret>(keys, contactContext(botId, contact._id), contact.sealed)

  if (!contact || !secret) return null
  const lastIn = await inboxMessages().findOne(
    { contactId: contact._id, fromMe: false, history: { $ne: true } },
    { sort: { at: -1 }, projection: { at: 1 } },
  )
  const quotedId = inReplyTo ? parseObjectId(inReplyTo) : null
  const quoted =
    quotedId &&
    (await inboxMessages().findOne({ _id: quotedId, contactId: contact._id, ...scope.message }))
  const sender =
    quoted &&
    contact.group &&
    !quoted.fromMe &&
    open<MessageSecret>(keys, messageContext(botId, contact._id, quoted.waId), quoted.sealed)
      ?.sender

  return {
    contactId: contact._id.toHexString(),
    chat: secret.chat,
    group: contact.group,
    marked: contact.marked,
    latest: await latestMessage(contact._id, scope),
    lastIn: lastIn?.at ?? null,
    ...(quoted
      ? {
          quote: {
            id: quoted.waId,
            fromMe: quoted.fromMe,
            ...(sender ? { participant: sender } : {}),
          },
        }
      : {}),
  }
}
