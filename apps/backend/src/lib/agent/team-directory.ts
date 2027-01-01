// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getTeamMembers } from '@/lib/identity'
import { withoutHiddenSessions } from '@/lib/identity/token-team-scope'
import { NOT_PROJECT_BOT } from '@/mexerica/projects/bot-marker'
import { isPublicBot } from '@/mexerica/public-bots'

import { agentConversations } from './db/shared'

export type DirectoryBot = {
  sessionId: string
  name: string
  avatar: string
  public: boolean
  reserved?: true
  /** The viewer's own, when it has team MCP servers and they may change it: whether teammates use them. */
  teammatesMcp?: boolean
}
export type DirectoryMember = {
  id: string
  name: string
  email: string
  avatarURL: string
  bots: DirectoryBot[]
}

const matches = (query: string, ...fields: string[]) =>
  fields.some((field) => field.toLowerCase().includes(query))

/**
 * The team's people and the Bots they may be reached through (#5683): every
 * member, their public Bots, and all of the viewer's own unless `onlyPublic`.
 * A query keeps the members whose name or email matches, or who have a matching Bot.
 */
export async function teamDirectory(
  teamId: string,
  viewerId: string,
  query = '',
  onlyPublic = false,
): Promise<DirectoryMember[]> {
  const members = await getTeamMembers(teamId)
  const bots = await agentConversations()
    .find(
      {
        teamId,
        ...withoutHiddenSessions(),
        userId: { $in: members.map((member) => member.id) },
        kind: { $ne: 'channel' },
        avatar: { $exists: true },
        ...NOT_PROJECT_BOT,
        archivedAt: { $exists: false },
        $or: [{ public: true }, ...(onlyPublic ? [] : [{ userId: viewerId }])],
      },
      {
        projection: {
          sessionId: 1,
          userId: 1,
          title: 1,
          avatar: 1,
          public: 1,
          reservedFromBots: 1,
          teammatesMcp: 1,
          'credentialAccess.mcpServerIds': 1,
        },
      },
    )
    .sort({ title: 1 })
    .toArray()
  const wanted = query.trim().toLowerCase()

  return members.flatMap((member) => {
    const theirs = bots
      .filter((bot) => bot.userId === member.id)
      .filter((bot) => isPublicBot(bot) || (!onlyPublic && bot.userId === viewerId))
      .map((bot) => ({
        sessionId: bot.sessionId,
        name: bot.title,
        avatar: bot.avatar ?? '',
        public: isPublicBot(bot),
        ...(bot.reservedFromBots ? { reserved: true as const } : {}),
        ...(bot.userId === viewerId &&
        bot.credentialAccess?.mcpServerIds?.length &&
        (bot.teammatesMcp || member.role === 'ADMINISTRATOR')
          ? { teammatesMcp: bot.teammatesMcp === true }
          : {}),
      }))

    const entry = (bots: DirectoryBot[]) => {
      const { id, name, email, avatarURL } = member

      return [{ id, name, email, avatarURL, bots }]
    }

    if (!wanted || matches(wanted, member.name, member.email)) return entry(theirs)
    const found = theirs.filter((bot) => matches(wanted, bot.name))

    return found.length ? entry(found) : []
  })
}
