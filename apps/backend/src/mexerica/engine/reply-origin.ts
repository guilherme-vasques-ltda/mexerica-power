import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseSessionConfigOptions, pickOf } from '@/lib/claude-code-preview/session-config-options'
import { signedInOwnerPost } from '@/mexerica/notebooks/post'

import { ENGINE } from './report'

import type { ChatGrant } from './actions'
import type { AgentConversation, ReplyOrigin } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { PromptTurnArgs } from '@/lib/claude-code-preview/prompt-turn-args'
import type { TeamPreviewClient } from '@/lib/claude-code-preview/team-openab-runtime'

type Turn = Pick<
  PromptTurnArgs,
  | 'conversationId'
  | 'userId'
  | 'conversationOwnerUserId'
  | 'teamId'
  | 'turnKey'
  | 'turnOrigin'
  | 'endpoint'
  | 'publicSearchRevision'
>

/** Only the model actually submitted to the host counts. A first turn may use the live session's default. */
export async function captureReplyOrigin(
  args: Turn,
  openabSessionId: string,
  submitted: string | undefined,
  client: Pick<TeamPreviewClient, 'getSessionConfigOptions'>,
) {
  const { conversationId, teamId, userId, endpoint, turnKey } = args
  const { runtimeId, engineKind } = endpoint

  if (
    !turnKey ||
    !runtimeId ||
    !engineKind ||
    endpoint.provider !== ENGINE ||
    args.publicSearchRevision ||
    args.turnOrigin !== 'trigger' ||
    (args.conversationOwnerUserId ?? userId) !== userId
  )
    return

  const model =
    submitted ??
    pickOf(
      parseSessionConfigOptions(
        (await client.getSessionConfigOptions(openabSessionId)).configOptions,
      ),
    ).model

  if (!model || model.length > 200) return
  const replyOrigin: ReplyOrigin = {
    botSessionId: conversationId,
    runtimeId,
    model,
    managed: engineKind === 'managed',
  }

  await agentConversations().updateOne(
    {
      sessionId: conversationId,
      teamId,
      userId,
      runtimeId,
      agentRuntime: ENGINE,
      'claudeCodePreviewContext.activeTurnKey': turnKey,
      'claudeCodePreviewContext.notebookSource.channelId': { $exists: true },
    },
    { $set: { 'claudeCodePreviewContext.replyOrigin': replyOrigin } },
  )
}

/** A native post is eligible only in the owner's chat that woke this very turn. */
export async function privateReplyOrigin(
  ctx: PreviewToolContext,
  grant: ChatGrant,
  bot: AgentConversation,
  channel: AgentConversation,
) {
  const turn = bot.claudeCodePreviewContext
  const source = turn?.notebookSource
  const origin = turn?.replyOrigin

  if (
    !origin ||
    !source?.messageId ||
    grant.publicSearch ||
    grant.channels.length !== 1 ||
    grant.channels[0] !== channel.sessionId ||
    ctx.userId !== bot.userId ||
    ctx.userId !== channel.userId ||
    ctx.sessionId !== bot.sessionId ||
    ctx.teamId !== bot.teamId ||
    ctx.teamId !== channel.teamId ||
    ctx.callerTurnKey !== grant.turn ||
    turn?.activeTurnKey !== grant.turn ||
    turn.activeTurnOrigin !== 'trigger' ||
    turn.activeScheduledTriggerId ||
    turn.unsignedText ||
    bot.runtimeId !== grant.runtime ||
    origin.runtimeId !== grant.runtime ||
    origin.botSessionId !== bot.sessionId ||
    source.channelId !== channel.sessionId ||
    !isBotChat(channel) ||
    channel.external ||
    channel.generalAccess !== 'none' ||
    !(await signedInOwnerPost(ctx.userId, channel.sessionId, source.messageId))
  )
    return

  return origin
}

/** Before notifying readers. No field on the client or model's view of the message is touched. */
export async function stampReplyOrigin(
  channel: AgentConversation,
  messageId: string,
  origin: ReplyOrigin,
) {
  if (!isBotChat(channel) || channel.agentSessionIds?.[0] !== origin.botSessionId) return

  await agentMessages().updateOne(
    {
      sessionId: channel.sessionId,
      userId: channel.userId,
      messageId,
      'metadata.source': 'agent.thread',
      'metadata.sourceSessionId': origin.botSessionId,
      'metadata.sender.type': 'agent',
      'metadata.sender.id': origin.botSessionId,
      replyOrigin: { $exists: false },
    },
    { $set: { replyOrigin: origin } },
  )
}
