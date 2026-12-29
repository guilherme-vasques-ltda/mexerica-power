import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'

import { prototypes } from './store'

import type { StorageBot } from '../bot-storage/bots'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** Offers a pair only in the owner's own Bot or a private one-to-one conversation. */
export async function previousProposal(
  ctx: PreviewToolContext,
  bot: StorageBot,
  artifactId: string,
  previous: number,
) {
  const chat = await getConversationBySessionId(ctx.sessionId)

  if (
    !chat ||
    chat.teamId !== bot.teamId ||
    chat.userId !== bot.userId ||
    chat.archivedAt ||
    chat.external ||
    chat.participantIds?.some((id) => id !== bot.userId)
  )
    return
  if (
    chat.sessionId !== bot.sessionId &&
    (!isBotChat(chat) ||
      chat.generalAccess !== 'none' ||
      chat.agentSessionIds?.[0] !== bot.sessionId)
  )
    return

  if (chat.sessionId === bot.sessionId && !isBot(chat) && chat.generalAccess !== 'none') return

  const line = await prototypes().findOne({ teamId: bot.teamId, botId: bot.sessionId, artifactId })
  const match = line?.versions.find((item) => item.version === previous)

  if (match) return { version: match.version, fileId: match.fileId }
}
