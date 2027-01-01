// Agents asked the same thing write at the same time, so none sees the others' answers and the
// guidance not to repeat them cannot work. The first to post is heard; another is shown what was
// said meanwhile, and posts again only if it still has something to add.
import { agentMessages, getConversationBySessionId } from '@/lib/agent/db'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { mayReadChrome } from '@/mexerica/chrome-extension/model-lock'

import type { AgentConversation } from '@/lib/agent/db'
import type { Filter } from 'mongodb'

const TRIES = 3

/** What channel_post answers in place of posting, with the posts the Agent had not seen. */
export const ANSWERED_NOTE =
  'Not posted: while you were writing, another Agent answered. Compare its post below with yours. ' +
  'If yours says the same, even in other words or with more detail, end your turn now without posting: the person already has the answer. ' +
  'Only if yours corrects it, or has something the person needs that is missing there, call channel_post again with just that part.'

/**
 * Where this Agent's answer to the newest person's post it read stands: `first` while no other
 * Agent answered, `late` once one did and it has not read that. `free` when its post answers
 * nobody else's question: it was called by name, has answered already, or is the only Agent.
 */
async function standing(
  channel: AgentConversation,
  agentId: string,
): Promise<'free' | 'first' | 'late'> {
  const read = channel.agentReadIndex?.[agentId]

  if (
    read === undefined ||
    channel.external ||
    (channel.agentSessionIds?.length ?? 0) < 2 ||
    // Its first post here shows the automations it was set up with.
    channel.pendingCreatedTriggers?.botSessionId === agentId
  )
    return 'free'
  const scope = { sessionId: channel.sessionId, userId: channel.userId }
  const asked = await agentMessages().findOne(
    { ...scope, index: { $lte: read }, 'metadata.sender.type': 'user' },
    { sort: { index: -1 } },
  )

  if (
    !asked ||
    parseMessageMetadata(asked.metadata)?.botMentions?.some(
      ({ id, mode }) => id === agentId && mode === 'wake',
    )
  )
    return 'free'
  const answers = await agentMessages()
    .find({ ...scope, index: { $gt: asked.index }, 'metadata.sender.type': 'agent' })
    .toArray()

  if (answers.some((post) => parseMessageMetadata(post.metadata)?.sender.id === agentId))
    return 'free'

  return answers.some((post) => post.index > read) ? 'late' : 'first'
}

/**
 * Posts an Agent's words unless another Agent answered first; then it returns the channel, for the
 * Agent to read that answer. `post` takes what must still hold as it is saved, and returns nothing
 * when it no longer does: two Agents that post at the same instant do not both come first.
 */
export async function postUnlessAnswered(
  { sessionId: channelId }: AgentConversation,
  { sessionId: agentId }: AgentConversation,
  post: (unchanged?: Filter<AgentConversation>) => Promise<string | undefined>,
): Promise<{ postedId?: string; answeredIn?: AgentConversation }> {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const channel = await getConversationBySessionId(channelId)
    const stands = channel ? await standing(channel, agentId) : 'free'

    if (!channel || stands === 'free') break
    // Its model may not be given what this channel carries, so it cannot be shown the answer.
    if (stands === 'late') {
      if (await mayReadChrome(agentId, [channelId])) return { answeredIn: channel }
      break
    }
    const postedId = await post({ messageCount: channel.messageCount })

    if (postedId) return { postedId }
  }

  return { postedId: await post() }
}
