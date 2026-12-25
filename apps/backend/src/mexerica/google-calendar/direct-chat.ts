// Rule of the person who owns the calendar (MEP-1073): a Bot uses it, even only to read, when the
// request is the person's own message typed in the app, in their direct chat with that Bot.
// Groups, channels, rooms, other people's messages, other agents, bridges, automations and tokens
// never reach it.
import { agentConversations } from '@/lib/agent/db/shared'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { getTeamMembership } from '@/lib/identity'

import { authorizedTurn } from '../device-apps/live-turn'
import { isProjectBot, projectBotAbove } from '../projects/bot-marker'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export type DirectChatDeps = {
  conversation: (ctx: PreviewToolContext) => Promise<DirectChatConversation | null>
  /** The person's own typed message in the app answered by this very turn; false otherwise. */
  humanTurn: (ctx: PreviewToolContext) => Promise<boolean>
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
  projectBotOf?: string
  projectBotId?: string
}

/** The Bot of this chat, and whether it is a project's own now or was one before. */
export type DirectChatBot = { botId: string; project?: 'own' | 'former' }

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
          projectBotOf: 1,
          projectBotId: 1,
        },
      },
    ) as Promise<DirectChatConversation | null>,
  humanTurn: async (ctx) => Boolean(await authorizedTurn(ctx)),
  member: async (ctx) => Boolean(await getTeamMembership(ctx.userId, ctx.teamId)),
})

const NOT_DIRECT =
  'The calendar is used only when the person asks in their own direct chat with this Bot, never from a group, a channel, a room, another agent or an automation. Nothing was read or changed. Tell the person, in their language.'

/** Why this turn may not touch the person's calendar, or null with the Bot's id. */
export async function directChat(
  ctx: PreviewToolContext,
  deps: DirectChatDeps,
): Promise<DirectChatBot | { problem: string }> {
  if (ctx.turnOrigin !== 'user' || !ctx.turnKey || ctx.bergaRole) return { problem: NOT_DIRECT }
  if ((ctx.conversationOwnerUserId ?? ctx.userId) !== ctx.userId) return { problem: NOT_DIRECT }
  const chat = await deps.conversation(ctx)

  if (
    !chat ||
    !isLiveBotOf(chat, ctx.userId, ctx.teamId) ||
    chat.group ||
    chat.external ||
    chat.externalBotPrivateRoom ||
    chat.externalBotDirectLink ||
    (chat.agentSessionIds?.length ?? 0) > 0 ||
    (chat.participantIds ?? []).some((id) => id !== ctx.userId)
  ) {
    return { problem: NOT_DIRECT }
  }
  if (!(await deps.member(ctx)) || !(await deps.humanTurn(ctx))) return { problem: NOT_DIRECT }

  if (isProjectBot(chat)) return { botId: chat.sessionId, project: 'own' }

  return { botId: chat.sessionId, ...(projectBotAbove(chat) ? { project: 'former' as const } : {}) }
}
