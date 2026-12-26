import { agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { isDirectTaskTurn } from '@/lib/claude-code-preview/private-task'

import { postedInOwnChat } from '../own-bot-turn'

import { privateRun } from './autonomy-read'
import { record } from './history-parts'

import type { AgentConversation } from '@/lib/agent/db/shared'

export async function directorOwnerTurn(
  args: Parameters<typeof isDirectTaskTurn>[0],
  turnKey: string,
  row: AgentConversation,
) {
  const active = row.claudeCodePreviewContext

  if (!turnKey || active?.activeTurnKey !== turnKey || active.unsignedText) return
  if (isDirectTaskTurn(args, 0)) {
    const message = args.messages.at(-1)!
    const meta = parseMessageMetadata(message.metadata)
    const part = message.parts[0]

    if (
      !message.id ||
      active.ownerRequestId !== message.id ||
      meta?.sender.onBehalfOf ||
      meta?.sourceSessionId ||
      message.parts.length !== 1 ||
      part?.type !== 'text' ||
      !(await privateRun(args.run))
    )
      return

    return { id: message.id, text: part.text.trim(), source: args.sessionId }
  }
  const source = active.notebookSource

  if (
    !source?.channelId ||
    args.origin !== 'trigger' ||
    args.resume ||
    args.scheduledTriggerId ||
    args.slackThread ||
    args.run.streamId !== source.streamId
  )
    return
  const { userId, teamId, sessionId, locale } = args

  if (
    !(await postedInOwnChat({
      userId,
      teamId,
      sessionId,
      locale,
      turnKey,
      callerTurnKey: active.activeTurnKey,
      turnOrigin: args.origin,
      callerTurnOrigin: active.activeTurnOrigin,
    }))
  )
    return
  const post = await agentMessages().findOne({
    sessionId: source.channelId,
    messageId: source.messageId,
    signedInPostId: source.messageId,
  })
  const part = record(post?.parts[0])

  if (post?.parts.length !== 1 || part?.type !== 'text' || typeof part.text !== 'string') return

  return { id: source.messageId, text: part.text.trim(), source: source.channelId }
}
