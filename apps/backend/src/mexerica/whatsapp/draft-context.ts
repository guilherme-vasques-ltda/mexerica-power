import { createHash } from 'node:crypto'
import { ObjectId } from 'mongodb'

import { users } from '@/lib/identity/shared'

import { inboxMessages } from './inbox-docs'
import { readSettings } from './settings'

import type { ReplyTarget } from './inbox-reply'
import type { WhatsappNumber } from './numbers'
import type { ReadScope } from './inbox-history'

export function groupCode(contactId: string) {
  return createHash('sha256').update(contactId).digest('hex').slice(0, 10).toUpperCase()
}

export async function latestMessage(contactId: ObjectId, scope: ReadScope) {
  const latest = await inboxMessages().findOne(
    { contactId, ...scope.message },
    { sort: { at: -1, _id: -1 }, projection: { _id: 1 } },
  )

  return latest?._id.toHexString()
}

export function destination(n: WhatsappNumber, t: ReplyTarget) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        n.botId,
        n.ownerId,
        n.teamId,
        n.generation,
        n.pairedAt,
        n.maskedNumber,
        t.contactId,
        t.chatKey,
        t.chat,
        t.group,
        t.quote,
      ]),
    )
    .digest('hex')
}

export function binding(n: WhatsappNumber, t: ReplyTarget) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        destination(n, t),
        n.policyRev,
        readSettings(n.settings),
        n.botReadsHistory,
        n.replyLimits,
        t.marked,
        t.latest,
        t.lastIn,
      ]),
    )
    .digest('hex')
}

export async function activeOwner(ownerId: string, since: Date) {
  if (!ObjectId.isValid(ownerId)) return false

  return Boolean(
    await users().findOne(
      {
        _id: new ObjectId(ownerId),
        mexericaBlockedAt: { $exists: false },
        $nor: [{ mexericaUnblockedAt: { $gte: since } }],
      },
      { projection: { _id: 1 } },
    ),
  )
}
