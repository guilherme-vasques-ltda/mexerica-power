// Who may do what in each kind of space (MEP-180). Every answer comes from rules the product
// already has: a bot is its owner's alone; a group follows who may read or post in the channel;
// a team space follows the member's role. A team admin does not open another person's bot.
import { getReadableConversation } from '@/lib/agent/db'
import { conversationAccess } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { isTeamIdShape } from '@/lib/team-id'
import { isAgentCaller, opensAsBot } from '@/mexerica/berga/guard'
import { observerMayReach } from '@/mexerica/reserved-bots/boundary'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { botSpace, ensureSpace } from './files'
import { botFolder, sharedFolder } from './names'

import type { StorageSpace } from './types'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export type SpaceAccess = {
  userId: string
  space: StorageSpace
  /** Upload, move, trash and restore. */
  write: boolean
  /** Delete for good: the person who pays for the space. */
  purge: boolean
  folder: (input: unknown) => string | null
  /** Where a listing starts when the app names no folder. */
  top: string
}

export type AuthedEnv = { Variables: AuthVariables }

type Ctx = Context<AuthedEnv>

/** A Bot the caller made, and the account that pays for its voice: its maker's. */
export type OwnedBot = { botId: string; teamId: string; userId: string; archived?: true }

const notFound = (what: string): never => {
  throw new AppError(404, 'not_found', `${what} not found`)
}

/** The team the caller is looking at, once their membership is checked. */
export const teamOf = (c: Ctx) => resolveVerifiedTeamId(c, readTeamIdCandidate(c))

async function readable(c: Ctx) {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const sessionId = c.req.param('sessionId') ?? ''
  // Mexerica (MEP-1574): an agent's token opens nothing inside another Bot's reserved boundary.
  const hidden = isAgentCaller(c) && !(await observerMayReach('', sessionId))
  const conversation = hidden ? null : await getReadableConversation(sessionId, userId, teamId)

  return { userId, conversation }
}

/** The caller's own bot; anything else answers as if it did not exist. */
export async function botAccess(c: Ctx): Promise<SpaceAccess> {
  const { userId, conversation: bot } = await readable(c)

  if (!bot?.teamId || !opensAsBot(c, bot) || conversationAccess(bot, userId) !== 'owner')
    return notFound('Bot')

  return {
    userId,
    space: await botSpace({ teamId: bot.teamId, sessionId: bot.sessionId, userId: bot.userId }),
    write: true,
    purge: true,
    folder: botFolder,
    top: 'recebidos',
  }
}

/** A group (a channel that is not a bot's 1:1 chat): its readers read, its posters write. */
export async function groupAccess(c: Ctx): Promise<SpaceAccess> {
  const { userId, conversation: group } = await readable(c)

  if (!group?.teamId || group.kind !== 'channel' || isBotChat(group)) return notFound('Group')
  if (conversationAccess(group, userId, false) === null) return notFound('Group')
  // Someone who left the team keeps no way in, the group's owner included.
  if (!(await getTeamMembership(userId, group.teamId))) return notFound('Group')

  return {
    userId,
    space: await ensureSpace({
      teamId: group.teamId,
      kind: 'group',
      ref: group.sessionId,
      payerUserId: group.userId,
    }),
    write: await canReplyIn(group, userId),
    purge: group.userId === userId,
    folder: sharedFolder,
    top: '',
  }
}

/** The team's space: every member reads, editors and admins write, its owner pays. */
export async function teamAccess(c: Ctx): Promise<SpaceAccess> {
  const userId = c.get('userId')
  const teamId = c.req.param('teamId') ?? ''
  const membership = isTeamIdShape(teamId) ? await getTeamMembership(userId, teamId) : null

  if (!membership) return notFound('Team')
  const payer = membership.team.ownerID
  // One space per team, whatever case the address used.
  const canonical = membership.team.id.toLowerCase()
  const writer = membership.role === 'ADMINISTRATOR' || membership.role === 'EDITOR'

  if (!payer) throw new AppError(409, 'storage_team_without_owner', 'This team has no owner')

  return {
    userId,
    space: await ensureSpace({
      teamId: canonical,
      kind: 'team',
      ref: canonical,
      payerUserId: payer,
    }),
    write: writer,
    purge: writer && payer === userId,
    folder: sharedFolder,
    top: '',
  }
}

/**
 * The Bot settings rule: a Bot is its maker's alone, as in its files and settings. Anyone else,
 * a teammate or another team included, is answered as if the Bot did not exist.
 */
export async function ownedBot(c: Ctx, botId: string): Promise<OwnedBot | null> {
  const userId = c.get('userId')
  const candidate = readTeamIdCandidate(c)
  const teamId = await resolveVerifiedTeamId(c, candidate)

  if (candidate && !teamId) return null
  const bot = botId ? await getReadableConversation(botId, userId, teamId) : null

  if (!bot?.teamId || (teamId && bot.teamId !== teamId)) return null
  if (!opensAsBot(c, bot) || conversationAccess(bot, userId) !== 'owner') return null
  if (!teamId && !(await getTeamMembership(userId, bot.teamId))) return null

  return {
    botId: bot.sessionId,
    teamId: bot.teamId,
    userId: bot.userId,
    ...(bot.archivedAt ? { archived: true as const } : {}),
  }
}
