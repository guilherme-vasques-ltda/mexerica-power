import { config } from '@/config'
import { pushTimelineEvent } from '@/lib/agent/db/participants'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'

import type { AgentConversation } from '@/lib/agent/db/shared'

const MAX_HANDOFFS = 2
const BEFORE_ANY_POST = -1

export type ChannelDiscussion = {
  /** The newest human post's stored index, supplied by the server. */
  token: number
  dispatched: number[]
  handoffs: number
  paused?: true
}

const scopeOf = (channel: AgentConversation) => ({
  sessionId: channel.sessionId,
  userId: channel.userId,
})

const limitDiscussion = (channel: AgentConversation) =>
  config.mexericaChannelRouter.limitDiscussion &&
  !channel.external &&
  (channel.agentSessionIds?.length ?? 0) > 1

async function resetDiscussion(channel: AgentConversation, token: number) {
  await agentConversations().updateOne(
    {
      ...scopeOf(channel),
      $or: [
        { mexericaDiscussion: { $exists: false } },
        { 'mexericaDiscussion.token': { $lt: token } },
      ],
    },
    { $set: { mexericaDiscussion: { token, dispatched: [], handoffs: 0 } } },
  )
}

/** Only a newly stored human post advances the channel's window. */
export async function openChannelDiscussion(channel: AgentConversation, messageId: string) {
  if (!limitDiscussion(channel)) return
  const post = await agentMessages().findOne(
    { ...scopeOf(channel), messageId },
    { projection: { index: 1 } },
  )

  if (post) await resetDiscussion(channel, post.index)
}

/**
 * Before fan-out, take one handoff for the whole turn. The window and the originating post
 * are in the atomic claim, so a retry or a simultaneous finish cannot spend it twice.
 */
export async function takeChannelHandoff(channel: AgentConversation, authorId: string) {
  if (!limitDiscussion(channel)) return true
  const scope = scopeOf(channel)
  const [first, [post]] = await Promise.all([
    readDiscussion(channel),
    agentMessages()
      .find(
        { ...scope, 'metadata.sender.id': authorId, 'metadata.sender.type': 'agent' },
        { projection: { index: 1 } },
      )
      .sort({ index: -1 })
      .limit(1)
      .toArray(),
  ])

  if (!first || !post) return false
  const token = first.mexericaDiscussion?.token ?? BEFORE_ANY_POST

  if (post.index <= token || (first.agentReadIndex?.[authorId] ?? BEFORE_ANY_POST) < token)
    return false
  if (!first.mexericaDiscussion) await resetDiscussion(channel, token)

  let state = first.mexericaDiscussion ?? (await readDiscussion(channel))?.mexericaDiscussion

  while (state?.token === token && !state.paused && !state.dispatched.includes(post.index)) {
    const paused = state.handoffs >= MAX_HANDOFFS
    const next: ChannelDiscussion = paused
      ? { ...state, paused: true }
      : {
          token,
          handoffs: state.handoffs + 1,
          dispatched: [...state.dispatched, post.index],
        }
    const accepted = await agentConversations().updateOne(
      {
        ...scope,
        'mexericaDiscussion.token': token,
        'mexericaDiscussion.handoffs': state.handoffs,
        'mexericaDiscussion.paused': { $exists: false },
      },
      {
        $set: { mexericaDiscussion: next },
        ...(paused
          ? {
              $push: pushTimelineEvent({
                kind: 'agents_paused',
                actorId: 'system',
                at: new Date(),
                turns: MAX_HANDOFFS,
              }),
            }
          : {}),
      },
    )

    if (accepted.modifiedCount) return !paused
    state = (await readDiscussion(channel))?.mexericaDiscussion
  }

  return false
}

function readDiscussion(channel: AgentConversation) {
  return agentConversations().findOne(scopeOf(channel), {
    projection: { mexericaDiscussion: 1, agentReadIndex: 1 },
  })
}

type WakePost = {
  index: number
  sender?: { type: string } | null
  contextOnly?: boolean
}

/**
 * Queued and reconnecting turns can still read addressed human posts and already admitted
 * handoffs. Other replies stay in the transcript as context for the next human request.
 */
export function hasChannelWake(channel: AgentConversation, posts: readonly WakePost[]) {
  const discussion = limitDiscussion(channel) ? channel.mexericaDiscussion : undefined

  return posts.some((post) => {
    if (!discussion || post.sender?.type === 'system' || !post.sender) return true
    if (post.sender.type === 'user') return !post.contextOnly

    return discussion.dispatched.includes(post.index)
  })
}

/** A first page of old, unadmitted posts can fill up before the newest person's post. */
export function wakePageStart(channel: AgentConversation, upTo: number | undefined) {
  const discussion = limitDiscussion(channel) ? channel.mexericaDiscussion : undefined

  if (discussion === undefined || upTo === undefined) return undefined
  const next = [discussion.token, ...discussion.dispatched]
    .filter((index) => index > upTo)
    .sort((a, b) => a - b)[0]

  return next === undefined ? undefined : next - 1
}
