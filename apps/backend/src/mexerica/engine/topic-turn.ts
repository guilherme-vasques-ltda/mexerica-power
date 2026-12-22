import { agentMessages } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { liveRelayActor } from '@/mexerica/bot-topics/relay'
import { relayRoom } from '@/mexerica/bot-topics/relay-authorization'
import { getBotTopicRoot, ownNativeTopic } from '@/mexerica/bot-topics/root'
import { externalLinks, internal } from '@/mexerica/internal-audience'

import { ENGINE } from './report'
import { validTopicGrant } from './topic-host'

import type { ChatGrant } from './actions'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** Whether the owner typed this post in the chat, signed in to the app. */
export async function signedInOwnerPost(userId: string, channel: string, messageId: string) {
  return Boolean(
    await agentMessages().findOne(
      {
        sessionId: channel,
        userId,
        messageId,
        signedInPostId: messageId,
        role: 'user',
        'metadata.sender.type': 'user',
        'metadata.sender.id': userId,
        'metadata.source': 'nuphos',
        'metadata.cliTokenId': { $exists: false },
        'metadata.unattested': { $exists: false },
      },
      { projection: { _id: 1 } },
    ),
  )
}

async function ownerRoomPost(actor: AgentConversation & { teamId: string }, channel: string) {
  const stamp = actor.claudeCodePreviewContext?.notebookSource

  if (!stamp?.messageId || stamp.channelId !== channel) return false
  const room = await relayRoom(actor)

  if (room?.sessionId !== channel || !internal(room, actor.teamId, await externalLinks([channel])))
    return false

  return signedInOwnerPost(actor.userId, channel, stamp.messageId)
}

export async function authorizedTopicTurn(ctx: PreviewToolContext, grant: ChatGrant) {
  const scope = grant.botTopicRelay?.scope

  if (!scope || !validTopicGrant(grant) || ctx.turnKey !== grant.turn) return false
  const { actor, channel } = await liveRelayActor(ctx)

  if (
    actor.agentRuntime !== ENGINE ||
    actor.runtimeId !== grant.runtime ||
    actor.archivedAt ||
    grant.channels[0] !== channel
  )
    return false
  if (scope === 'topic')
    return (
      ctx.turnOrigin === 'user' && Boolean(await ownNativeTopic(ctx.sessionId, ctx, grant.runtime))
    )

  const root = await getBotTopicRoot(ctx.sessionId, ctx)

  if (root?.agentRuntime !== ENGINE || root.runtimeId !== grant.runtime) return false
  if (scope === 'answer') return ctx.turnOrigin === 'user' && channel === undefined

  return channel === undefined
    ? ctx.turnOrigin === 'user' && Boolean(actor.claudeCodePreviewContext?.ownerRequestId)
    : ctx.turnOrigin === 'trigger' && (await ownerRoomPost(root, channel))
}

export async function nativeChatGrant(
  base: ChatGrant,
  ctx: PreviewToolContext,
  topic: boolean,
  questionIds?: readonly string[],
): Promise<ChatGrant> {
  const rootScope = questionIds?.length ? 'answer' : 'root'
  const scope = topic ? 'topic' : rootScope
  const grant: ChatGrant = {
    ...base,
    botTopicRelay: { version: 1, scope },
    ...(scope === 'answer' ? { botTopicQuestionIds: [...new Set(questionIds)] } : {}),
  }

  if (await authorizedTopicTurn(ctx, grant).catch(() => false)) return grant
  if (scope === 'root') return base
  throw new AppError(409, 'bot_topic_unavailable', 'This private conversation is unavailable.')
}
