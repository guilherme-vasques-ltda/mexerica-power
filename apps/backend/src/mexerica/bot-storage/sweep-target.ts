import { getConversationBySessionId } from '@/lib/agent/db'
import { isBotChat } from '@/lib/agent/db/archive'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { getTeamMembership } from '@/lib/identity'

import { botOfConversation } from './bots'
import { botSpace, ensureSpace } from './files'

import type { StorageBot } from './bots'
import type { StorageFile, StorageSpace } from './types'
import type { FileTransferGroup } from '@/models'

/** Where a batch's files go, and who is named as having made them. */
export type Target = { space: () => Promise<StorageSpace>; author: StorageFile['createdBy'] }

/**
 * A batch's target: the bot's private space when its owner made it in the bot's chat, or the
 * group's space when a team member who may post in the group made it there; else none.
 */
export async function targetOf(shared: boolean, group: FileTransferGroup): Promise<Target | null> {
  if (!group.sessionId) return null
  const teamId = group.teamId.toHexString()
  const bot: StorageBot | null = await botOfConversation(group.sessionId, teamId)

  if (bot)
    return bot.userId === group.userId
      ? {
          space: () => botSpace(bot),
          author:
            group.direction === 'upload'
              ? { userId: group.userId }
              : { botSessionId: bot.sessionId },
        }
      : null
  if (!shared) return null
  const channel = await getConversationBySessionId(group.sessionId)

  if (
    channel?.teamId !== teamId ||
    channel.kind !== 'channel' ||
    isBotChat(channel) ||
    !(await getTeamMembership(group.userId, teamId)) ||
    !(await canReplyIn(channel, group.userId))
  )
    return null

  return {
    space: () =>
      ensureSpace({ teamId, kind: 'group', ref: channel.sessionId, payerUserId: channel.userId }),
    author: { userId: group.userId },
  }
}
