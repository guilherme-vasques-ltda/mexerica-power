// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'

import { entries } from './store'

const batch = 200
let cursor: string | undefined

// Session IDs can be reused. Only physical removal of the original conversation
// is authoritative, regardless of archive flags, visibility or membership.
export async function sweepOrphanNotebooks(): Promise<void> {
  const page = await entries()
    .find(cursor ? { _id: { $gt: cursor } } : {}, {
      projection: { teamId: 1, target: 1, conversationObjectId: 1 },
    })
    .sort({ _id: 1 })
    .limit(batch)
    .toArray()
  const linked = page.flatMap(({ _id, teamId, target, conversationObjectId }) =>
    conversationObjectId instanceof ObjectId ? [{ _id, teamId, target, conversationObjectId }] : [],
  )

  if (linked.length) {
    const rooms = await agentConversations()
      .find(
        { _id: { $in: linked.map((entry) => entry.conversationObjectId) } },
        {
          projection: { _id: 1 },
        },
      )
      .toArray()
    const kept = new Set(rooms.map((room) => room._id.toHexString()))
    const lost = linked.filter((entry) => !kept.has(entry.conversationObjectId.toHexString()))

    if (lost.length) await entries().deleteMany({ $or: lost })
  }
  cursor = page.length === batch ? page.at(-1)?._id : undefined
}
