// MEP-1768: which of a turn's messages are fires of an automation that speaks only when there is
// news. A fire reaches its own conversation as itself, and a Bot's chat as a post whose wake notice
// carries it.
import { ObjectId } from 'mongodb'

import { CHANNEL_SENDER_PREFIX } from '@/lib/agent/db/channel-notes'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { triggerIdOf } from '@/lib/agent/trigger-missed-runs'

export type NewsFire = {
  triggerId: string
  /** The fire's own message, also when a chat's notice brought it. */
  messageId: string
  channelId?: string
  /** False when the notice brought other posts too, which may be a person's. */
  alone: boolean
  trial?: true
}

type Delivered = { id: string; metadata?: unknown }

function fireOf({ id, metadata }: Delivered): NewsFire | undefined {
  const parsed = parseMessageMetadata(metadata)

  if (!parsed) return undefined
  const triggerId = triggerIdOf({ source: parsed.source, metadata: parsed })

  if (triggerId) return { triggerId, messageId: id, alone: true }
  const { channelPost, sender, source } = parsed
  const posted =
    channelPost &&
    sender.id.startsWith(CHANNEL_SENDER_PREFIX) &&
    triggerIdOf({
      source,
      metadata: { ...parsed, sender: { ...channelPost.sender, id: channelPost.sender.id } },
    })

  if (!channelPost || !posted) return undefined

  return {
    triggerId: posted,
    messageId: channelPost.id,
    channelId: sender.id.slice(CHANNEL_SENDER_PREFIX.length),
    alone: channelPost.more === 0,
  }
}

/** The fires among `messages` whose automation is set to speak only when there is news. */
export async function newsFires(messages: readonly Delivered[]): Promise<NewsFire[]> {
  const fires = messages.flatMap((message) => fireOf(message) ?? [])

  if (fires.length === 0) return []
  const rows = await agentTriggers()
    .find({
      _id: { $in: [...new Set(fires.map((fire) => fire.triggerId))].map((id) => new ObjectId(id)) },
      notifyMode: 'news',
    })
    .project<{ _id: ObjectId; savingsTrial?: { id: string } }>({ _id: 1, 'savingsTrial.id': 1 })
    .toArray()
  const news = new Map(rows.map((row) => [row._id.toHexString(), row]))

  return fires.flatMap((fire) => {
    const row = news.get(fire.triggerId)

    if (!row) return []
    if (!row.savingsTrial) return [fire]

    return [{ ...fire, trial: true as const }]
  })
}
