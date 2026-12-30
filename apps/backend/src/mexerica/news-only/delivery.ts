// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** Links only a persisted in-app post to one input from the same authenticated running turn. */
export async function recordNewsDelivery(
  ctx: PreviewToolContext,
  channel: AgentConversation,
  postId: string,
) {
  const turnKey = ctx.callerTurnKey

  if (
    !turnKey ||
    turnKey !== ctx.turnKey ||
    ctx.callerTurnOrigin !== 'trigger' ||
    channel.teamId !== ctx.teamId ||
    channel.external
  )
    return
  const bot = await agentConversations().findOne({
    sessionId: ctx.sessionId,
    teamId: ctx.teamId,
    userId: ctx.userId,
    'claudeCodePreviewContext.activeTurnKey': turnKey,
    'claudeCodePreviewContext.activeTurnOrigin': 'trigger',
  })
  const fire = bot?.claudeCodePreviewContext?.newsTurn?.fire

  if (!fire || !ObjectId.isValid(fire.triggerId)) return
  const post = await agentMessages().findOne(
    {
      sessionId: channel.sessionId,
      userId: channel.userId,
      messageId: postId,
      'metadata.source': 'agent.thread',
      'metadata.sourceSessionId': ctx.sessionId,
      'metadata.sender.type': 'agent',
    },
    { projection: { _id: 1 } },
  )

  if (!post) return
  await agentTriggers().updateOne(
    {
      _id: new ObjectId(fire.triggerId),
      userId: ctx.userId,
      teamId: ctx.teamId,
      newsRuns: { $elemMatch: { id: fire.messageId, receiptChannelId: { $exists: false } } },
    },
    { $set: { 'newsRuns.$.receiptChannelId': channel.sessionId } },
  )
}
