import { Hono } from 'hono'
import { z } from 'zod'

import { agentConversations, getConversation } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { zv } from '@/lib/validate'
import { requireAuth } from '@/middleware/auth'

import {
  gmailAccountSummaries,
  gmailAccountsEnabled,
  legacyGmailAccount,
  renameGmailAccount,
} from './gmail-accounts'
import { gmailAccountId, legacyGmailId } from './gmail-policy'

import type { Context } from 'hono'
import type { AuthVariables } from '@/middleware/auth'

const objectId = z.string().regex(/^[0-9a-f]{24}$/u)
const rename = z.object({ name: z.string().max(512) }).strict()
const grant = z
  .object({
    ids: z.array(objectId).max(64),
    activeId: objectId.nullable(),
    revision: z.number().int().nonnegative(),
  })
  .strict()
  .refine(({ ids, activeId }) => activeId === null || ids.includes(activeId))

export const gmailAccountRoutes = new Hono<{ Variables: AuthVariables }>()

gmailAccountRoutes.use('/:teamId/*', requireAuth, async (c, next) => {
  if (!gmailAccountsEnabled())
    throw new AppError(404, 'gmail_accounts_disabled', 'Named Gmail accounts are not enabled')
  if (c.get('cliToken') || c.get('agentRun'))
    throw new AppError(403, 'forbidden', 'Only the signed-in owner can manage Gmail accounts')
  const teamId = c.req.param('teamId')

  if (
    !teamId ||
    !objectId.safeParse(teamId).success ||
    !(await getTeamMembership(c.get('userId'), teamId))
  ) {
    throw new AppError(404, 'not_found', 'Team not found')
  }
  await next()
})

gmailAccountRoutes.get('/:teamId', async (c) =>
  c.json({
    version: 1,
    accounts: await gmailAccountSummaries(c.get('userId'), c.req.param('teamId')),
  }),
)

gmailAccountRoutes.patch('/:teamId/accounts/:connectionId', zv('json', rename), async (c) => {
  const id = objectId.safeParse(c.req.param('connectionId'))

  if (!id.success) throw new AppError(404, 'not_found', 'Gmail account not found')
  await renameGmailAccount(
    c.get('userId'),
    c.req.param('teamId'),
    id.data,
    c.req.valid('json').name,
  )

  return c.body(null, 204)
})

async function ownBot(c: Context<{ Variables: AuthVariables }, '/:teamId/bots/:sessionId'>) {
  const { teamId, sessionId } = c.req.param()
  const userId = c.get('userId')
  const bot = await getConversation(sessionId, userId, teamId)

  if (!isLiveBotOf(bot, userId, teamId)) throw new AppError(404, 'not_found', 'Bot not found')

  return bot
}

gmailAccountRoutes.get('/:teamId/bots/:sessionId', async (c) => {
  const bot = await ownBot(c)
  const stored = bot.mexericaGmailGrant
  const accounts = await gmailAccountSummaries(bot.userId, bot.teamId)
  const legacy = stored ? undefined : await legacyGmailAccount(bot.userId, bot.teamId)
  const providers = bot.credentialAccess?.personalCredentialIds
  const activeId = gmailAccountId(
    stored,
    !providers || providers.includes('gmail'),
    legacyGmailId(legacy, bot.createdAt),
  )

  return c.json({
    version: 1,
    accounts,
    grant: {
      ids: stored?.ids ?? (activeId ? [activeId] : []),
      activeId,
      revision: stored?.revision ?? 0,
    },
  })
})

gmailAccountRoutes.put('/:teamId/bots/:sessionId', zv('json', grant), async (c) => {
  const bot = await ownBot(c)
  const { ids, activeId, revision } = c.req.valid('json')
  await legacyGmailAccount(bot.userId, bot.teamId)
  const previousIds = new Set(bot.mexericaGmailGrant?.ids)
  const available = new Set(
    (await gmailAccountSummaries(bot.userId, bot.teamId)).map(({ id }) => id),
  )

  if (
    ids.some((id) => !available.has(id) && !previousIds.has(id)) ||
    (activeId && !available.has(activeId))
  ) {
    throw new AppError(404, 'not_found', 'Gmail account not found')
  }
  const result = await agentConversations().updateOne(
    {
      sessionId: bot.sessionId,
      userId: bot.userId,
      teamId: bot.teamId,
      archivedAt: { $exists: false },
      kind: { $ne: 'channel' },
      avatar: { $type: 'string' },
      ...(revision === 0
        ? { mexericaGmailGrant: { $exists: false } }
        : { 'mexericaGmailGrant.revision': revision }),
    },
    { $set: { mexericaGmailGrant: { ids: [...new Set(ids)], activeId, revision: revision + 1 } } },
  )

  if (!result.matchedCount)
    throw new AppError(409, 'gmail_grant_changed', 'Gmail access changed; reload it and try again')

  return c.body(null, 204)
})
