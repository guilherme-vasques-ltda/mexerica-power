// Rule of the person who owns the calendar (MEP-1073): a Bot uses it, even only to read, when the
// request is the person's own message sent from the app, in the Bot's conversation or in their private
// chat with it. Groups, channels, rooms, other people's messages, other agents, a Bot nested under
// another conversation, a project's Bot, bridges, automations and tokens never reach it. Otto,
// Calendly and personal Linear follow the same rule.
import { agentConversations } from '@/lib/agent/db/shared'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { getTeamMembership } from '@/lib/identity'

import { postedInOwnChat, typedToBot } from '../own-bot-turn'
import { isProjectBot, projectBotAbove } from '../projects/bot-marker'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export type DirectChatDeps = {
  conversation: (ctx: PreviewToolContext) => Promise<DirectChatConversation | null>
  /** The person's own typed message in the app answered by this very turn; false otherwise. */
  humanTurn: (ctx: PreviewToolContext) => Promise<boolean>
  /** The person's own post in their private chat with the Bot woke this very turn. */
  chatTurn: (ctx: PreviewToolContext) => Promise<boolean>
  member: (ctx: PreviewToolContext) => Promise<boolean>
}

export type DirectChatConversation = {
  sessionId: string
  userId: string
  teamId?: string
  kind?: string
  avatar?: string | null
  archivedAt?: unknown
  group?: true
  external?: string
  externalBotPrivateRoom?: true
  externalBotDirectLink?: string
  participantIds?: string[]
  agentSessionIds?: string[]
  parentSessionId?: string
  projectBotOf?: string
  projectBotId?: string
}

/** The Bot of this chat, and whether it was a project's own before. */
export type DirectChatBot = { botId: string; project?: 'former' }

export const directChatDefaults = (): DirectChatDeps => ({
  conversation: (ctx) =>
    agentConversations().findOne(
      { sessionId: ctx.sessionId, teamId: ctx.teamId },
      {
        projection: {
          sessionId: 1,
          userId: 1,
          teamId: 1,
          kind: 1,
          avatar: 1,
          archivedAt: 1,
          group: 1,
          external: 1,
          externalBotPrivateRoom: 1,
          externalBotDirectLink: 1,
          participantIds: 1,
          agentSessionIds: 1,
          parentSessionId: 1,
          projectBotOf: 1,
          projectBotId: 1,
        },
      },
    ) as Promise<DirectChatConversation | null>,
  humanTurn: typedToBot,
  chatTurn: postedInOwnChat,
  member: async (ctx) => Boolean(await getTeamMembership(ctx.userId, ctx.teamId)),
})

const NOT_DIRECT =
  'The calendar is used only when the person asks in their own direct chat with this Bot, never from a group, a channel, a room, another agent or an automation. Nothing was read or changed. Tell the person, in their language.'

export const PROJECT_BOT =
  'A project’s Bot uses none of the person’s connections, their calendars included. Nothing was read or changed. Tell the person, in their language, that they can ask one of their other Bots.'

/** Why this turn may not touch the person's own connections, or the Bot that may be allowed on them. */
export async function directChat(
  ctx: PreviewToolContext,
  deps: DirectChatDeps,
): Promise<DirectChatBot | { problem: string }> {
  const asked =
    ctx.turnOrigin === 'user' ? deps.humanTurn : ctx.turnOrigin === 'trigger' && deps.chatTurn

  if (!asked || !ctx.turnKey || ctx.bergaRole === 'leader') return { problem: NOT_DIRECT }
  if ((ctx.conversationOwnerUserId ?? ctx.userId) !== ctx.userId) return { problem: NOT_DIRECT }
  const chat = await deps.conversation(ctx)

  if (
    !chat ||
    !isLiveBotOf(chat, ctx.userId, ctx.teamId) ||
    chat.group ||
    chat.external ||
    chat.externalBotPrivateRoom ||
    chat.externalBotDirectLink ||
    chat.parentSessionId ||
    (chat.agentSessionIds?.length ?? 0) > 0 ||
    (chat.participantIds ?? []).some((id) => id !== ctx.userId)
  ) {
    return { problem: NOT_DIRECT }
  }
  if (!(await deps.member(ctx)) || !(await asked(ctx))) return { problem: NOT_DIRECT }

  if (isProjectBot(chat)) return { problem: PROJECT_BOT }

  return { botId: chat.sessionId, ...(projectBotAbove(chat) ? { project: 'former' as const } : {}) }
}
