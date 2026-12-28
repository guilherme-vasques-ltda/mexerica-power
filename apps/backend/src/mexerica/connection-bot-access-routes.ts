import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import {
  botAccessChoice,
  botsToConfirm,
  botsToConfirmOn,
  readBotAccess,
  writeBotAccess,
} from './connection-bot-access'
import { connectionRef } from './connection-policy'

import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

const objectId = z.string().regex(/^[0-9a-f]{24}$/u)
const body = z.strictObject({ choice: botAccessChoice, revision: z.number().int().nonnegative() })

/**
 * Which of the member's Bots use one of their own Mexerica Plugins accounts: all of them, or the
 * ones picked. Mounted behind the signed-in session the per Bot permissions ask for.
 */
export function createBotAccessRoutes(
  role: (userId: string, teamId: string) => Promise<string | null>,
) {
  const app = new Hono<{ Variables: AuthVariables }>()

  const scopeOf = async (c: Context<{ Variables: AuthVariables }>) => {
    const teamId = c.req.param('teamId') ?? ''
    const ref = connectionRef.safeParse(c.req.param('connection'))
    const ownerId = c.get('userId')

    if (
      !objectId.safeParse(teamId).success ||
      !ref.success ||
      ref.data.source !== 'composio' ||
      !(await role(ownerId, teamId))
    ) {
      throw new AppError(404, 'not_found', 'Connection not found')
    }

    return { teamId, ownerId, id: ref.data.id }
  }

  // The Bots the member confirms by name before choosing all for a new account.
  app.get('/:teamId/bots-to-confirm', async (c) => {
    const teamId = c.req.param('teamId')
    const ownerId = c.get('userId')

    if (!objectId.safeParse(teamId).success || !(await role(ownerId, teamId)))
      throw new AppError(404, 'not_found', 'Team not found')

    return c.json(await botsToConfirm({ teamId, ownerId }))
  })

  app.get('/:teamId/connections/:connection/bots-to-confirm', async (c) => {
    const { teamId, ownerId, id } = await scopeOf(c)

    return c.json(await botsToConfirmOn(teamId, ownerId, id))
  })

  app.get('/:teamId/connections/:connection/bots', async (c) => {
    const { teamId, ownerId, id } = await scopeOf(c)

    return c.json(await readBotAccess(teamId, ownerId, id))
  })

  app.put('/:teamId/connections/:connection/bots', zv('json', body), async (c) => {
    const { choice, revision } = c.req.valid('json')

    return c.json(await writeBotAccess({ ...(await scopeOf(c)), revision }, choice))
  })

  return app
}
