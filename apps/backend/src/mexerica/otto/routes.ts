import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { newBotsChoice } from '../account-bots'
import { botAccessChoice } from '../connection-bot-access'
import { personSessionOnly } from '../google-calendar/routes'
import { currentEntry } from '../official-mcp/membership'

import { ottoAvailable, requireOtto } from './availability'
import {
  accountRow,
  connectAccount,
  disconnectAccount,
  listAccounts,
  MAX_ACCOUNTS,
  refreshAccount,
  renameAccount,
  setAccountBot,
  setNewBots,
} from './connections'
import { scheduled } from './posts'

import type { OttoDeps } from './client'
import type { Owner } from './connections'
import type { AuthVariables } from '@/lib/identity/request-variables'

type Vars = { Variables: AuthVariables & { teamId: string } }

const connectBody = z
  .object({
    key: z.string().min(1).max(600),
    name: z.string().trim().max(64).nullable().optional(),
    bots: botAccessChoice.optional(),
  })
  .strict()
const renameBody = z.object({ name: z.string().trim().min(1).max(64) }).strict()
const botId = z.string().min(1).max(128)

/** A person's own Otto accounts in a team, managed only by the person signed in to the app. */
export function createOttoRoutes(deps: OttoDeps = {}) {
  const team = new Hono<Vars>()

  team.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  team.use('*', personSessionOnly)

  const owner = async (c: { get: (key: 'teamId' | 'userId') => string }): Promise<Owner> => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const membership = await currentEntry(teamId, userId)

    if (membership === null) throw new AppError(403, 'forbidden', 'Only a member of this team')

    return { teamId, userId, membership }
  }

  team.get('/', async (c) => {
    const available = ottoAvailable()
    const me = await owner(c)

    return c.json({
      version: 1 as const,
      /** A new account asks which Bots use it. */
      botAccess: true as const,
      available,
      maxAccounts: MAX_ACCOUNTS,
      accounts: available ? await listAccounts(me) : [],
    })
  })

  team.use('/accounts/*', async (_c, next) => {
    requireOtto()
    await next()
  })
  team.use('/accounts', async (_c, next) => {
    requireOtto()
    await next()
  })
  team.use('/scheduled', async (_c, next) => {
    requireOtto()
    await next()
  })

  team.post('/accounts', zv('json', connectBody), async (c) =>
    c.json(await connectAccount(await owner(c), c.req.valid('json'), deps)),
  )
  team.patch('/accounts/:id', zv('json', renameBody), async (c) =>
    c.json(await renameAccount(await owner(c), c.req.param('id'), c.req.valid('json').name)),
  )
  team.post('/accounts/:id/refresh', async (c) =>
    c.json(await refreshAccount(await owner(c), c.req.param('id'), deps)),
  )
  team.put('/accounts/:id/bots/:botId', async (c) =>
    c.json(
      await setAccountBot(
        await owner(c),
        c.req.param('id'),
        botId.parse(c.req.param('botId')),
        true,
      ),
    ),
  )
  team.delete('/accounts/:id/bots/:botId', async (c) =>
    c.json(
      await setAccountBot(
        await owner(c),
        c.req.param('id'),
        botId.parse(c.req.param('botId')),
        false,
      ),
    ),
  )
  team.put('/accounts/:id/new-bots', zv('json', newBotsChoice), async (c) =>
    c.json(await setNewBots(await owner(c), c.req.param('id'), c.req.valid('json').allowed)),
  )
  team.delete('/accounts/:id', async (c) =>
    c.json(await disconnectAccount(await owner(c), c.req.param('id'))),
  )

  /** The scheduled posts of every account, for the app's Calendar; an account that fails is named. */
  team.get('/scheduled', async (c) => {
    const me = await owner(c)
    const accounts = (await listAccounts(me)).filter((account) => account.status === 'active')
    const results = await Promise.all(
      accounts.map(async (account) => {
        try {
          const queue = await scheduled(await accountRow(me, account.id), deps)

          return { accountId: account.id, name: account.name, ok: true as const, ...queue }
        } catch {
          return { accountId: account.id, name: account.name, ok: false as const, posts: [] }
        }
      }),
    )

    return c.json({ accounts: results })
  })

  return team
}

export const ottoRoutes = createOttoRoutes()
