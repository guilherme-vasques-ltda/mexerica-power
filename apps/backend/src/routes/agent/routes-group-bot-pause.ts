// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { guestOf } from '@/lib/agent/db/bot-guests'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { reviewGroupBotPause } from '@/mexerica/group-bot-pause/review'
import { setGroupBotPause } from '@/mexerica/group-bot-pause/store'
import { canPauseGroupBotIn } from '@/mexerica/group-bot-pause/view'
import { isPublicBot } from '@/mexerica/public-bots'
import { guestBotsOpen } from '@/mexerica/public-bots-state'

import {
  assertConversationSendable,
  readTeamIdCandidate,
  resolveVerifiedTeamId,
} from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const groupBotPath = '/conversations/:sessionId/agents/:agentSessionId/group-pause'
const change = z.discriminatedUnion('paused', [
  z.object({ paused: z.literal(true) }),
  z.object({
    paused: z.literal(false),
    receipt: z.object({
      version: z.uuid(),
      through: z.number().int().nonnegative(),
      lead: z.string().nullable(),
    }),
  }),
])

async function ownedGroupBot(c: Context<{ Variables: AuthVariables }, typeof groupBotPath>) {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId || c.get('cliToken') || c.get('agentRun'))
    throw new AppError(403, 'forbidden', 'Group ownership is required.')
  const channel = await assertConversationSendable(c.req.param('sessionId'), userId, teamId)

  if (!channel || channel.archivedAt || !canPauseGroupBotIn(channel))
    throw new AppError(404, 'not_found', 'Group conversation not found.')
  if (channel.userId !== userId)
    throw new AppError(403, 'forbidden', 'Group ownership is required.')

  const botId = c.req.param('agentSessionId')

  if (!/^[A-Za-z0-9_-]+$/.test(botId) || !channel.agentSessionIds?.includes(botId))
    throw new AppError(404, 'not_found', 'The agent is no longer in this group.')
  const bot = await getConversationBySessionId(botId)

  if (
    !bot?.avatar ||
    bot.kind === 'channel' ||
    bot.archivedAt ||
    bot.teamId !== teamId ||
    !(await getTeamMembership(bot.userId, teamId)) ||
    (guestOf(channel, botId) && (!isPublicBot(bot) || !(await guestBotsOpen())))
  )
    throw new AppError(404, 'not_found', 'The agent is no longer available in this group.')

  return { channel, bot }
}

export const groupBotPauseRoutes = new Hono<{ Variables: AuthVariables }>()

groupBotPauseRoutes.get(groupBotPath, async (c) => {
  const { channel, bot } = await ownedGroupBot(c)

  return c.json(await reviewGroupBotPause(channel, bot))
})

groupBotPauseRoutes.patch(groupBotPath, async (c) => {
  const parsed = change.safeParse(await c.req.json().catch(() => null))

  if (!parsed.success) throw new AppError(400, 'invalid_request', 'A pause or review is required.')
  if (parsed.data.paused && !config.mexericaGroupBotPauseEnabled)
    throw new AppError(403, 'group_bot_pause_disabled', 'Pausing agents is disabled.')
  const { channel, bot } = await ownedGroupBot(c)

  await setGroupBotPause(
    channel,
    bot.sessionId,
    parsed.data.paused ? undefined : parsed.data.receipt,
  )

  return c.body(null, 204)
})
