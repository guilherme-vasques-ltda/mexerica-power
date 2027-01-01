// An Agent's role is for people to read: it is added to the answers a signed-in app gets, never to
// a tool result, a prompt or a notice, and is read from the Agent each time.
import { isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { DirectoryMember } from '@/lib/agent/team-directory'

const MAX_ROLE_LENGTH = 60
// Control characters, line and paragraph separators, and text direction marks.
const REFUSED = /[\p{Cc}\u2028\u2029\p{Bidi_Control}]/u

export const isRole = (text: string) =>
  Array.from(text).length <= MAX_ROLE_LENGTH && !REFUSED.test(text)

/** An Agent's role as typed: one short line, or empty to remove it. */
export function parseRole(value: unknown): string {
  const role = typeof value === 'string' ? value.trim() : undefined

  if (role === undefined || !isRole(role))
    throw new AppError(
      400,
      'invalid_request',
      `role must be one line of at most ${String(MAX_ROLE_LENGTH)} characters`,
    )

  return role
}

/** Stores the role on the owner's Bot; false when it is not a Bot of theirs. */
export async function setBotRole(
  sessionId: string,
  userId: string,
  teamId: string,
  role: string,
): Promise<boolean> {
  const { matchedCount } = await agentConversations().updateOne(
    { sessionId, userId, teamId, kind: { $ne: 'channel' }, avatar: { $exists: true } },
    role ? { $set: { mexericaBotRole: role } } : { $unset: { mexericaBotRole: '' } },
  )

  return matchedCount > 0
}

/** On the detail its owner reads, a Bot always says its role, so an app knows it can edit it. */
export function botRoleField(conversation: AgentConversation, viewerId: string) {
  return conversation.userId === viewerId && isBot(conversation)
    ? { role: conversation.mexericaBotRole ?? '' }
    : {}
}

/** On a list row, the viewer's own Bot says its role when it has one. */
export function listedBotRoleField(
  conversation: { userId: string; kind?: string; avatar?: string; mexericaBotRole?: string },
  viewerId: string,
) {
  return conversation.userId === viewerId && isBot(conversation) && conversation.mexericaBotRole
    ? { role: conversation.mexericaBotRole }
    : {}
}

async function rolesOf(sessionIds: string[]): Promise<Map<string, string | undefined>> {
  if (sessionIds.length === 0) return new Map()
  const rows = await agentConversations()
    .find({ sessionId: { $in: sessionIds }, mexericaBotRole: { $exists: true } })
    .project<Pick<AgentConversation, 'sessionId' | 'mexericaBotRole'>>({
      _id: 0,
      sessionId: 1,
      mexericaBotRole: 1,
    })
    .toArray()

  return new Map(rows.map((row) => [row.sessionId, row.mexericaBotRole]))
}

/** A channel's agents with their roles. A guest made private again keeps its own to itself. */
export async function withAgentRoles<T extends { sessionId: string; inactiveGuest?: true }>(
  agents: T[],
): Promise<(T & { role?: string })[]> {
  const roles = await rolesOf(
    agents.filter((agent) => !agent.inactiveGuest).map((agent) => agent.sessionId),
  )

  return agents.map((agent) => {
    const role = roles.get(agent.sessionId)

    return role ? { ...agent, role } : agent
  })
}

/** The directory's Bots with their roles. */
export async function withBotRoles(members: DirectoryMember[]) {
  const roles = await rolesOf(members.flatMap((member) => member.bots.map((bot) => bot.sessionId)))

  return members.map((member) => ({
    ...member,
    bots: member.bots.map((bot) => {
      const role = roles.get(bot.sessionId)

      return role ? { ...bot, role } : bot
    }),
  }))
}
