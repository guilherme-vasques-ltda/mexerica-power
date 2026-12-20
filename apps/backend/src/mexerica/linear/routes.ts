import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { zv } from '@/lib/validate'

import { currentEntry } from '../official-mcp/membership'

import { requireLinear } from './availability'
import { connectAccount } from './connect'
import { disconnectAccount, renameAccount } from './connections'
import { setAccountBot, setNewBots } from './grants'
import { linearStatus } from './status'
import { taskConfirmInput, taskPreviewInput } from './task-contract'
import { currentTaskOwner } from './task-destination'
import { confirmLinearTask, previewLinearTask } from './task-service'

import type { LinearDeps, Owner } from './connections'
import type { AuthVariables } from '@/lib/identity/request-variables'

const keyBody = z.object({ key: z.string().min(1).max(4096) }).strict()
const nameBody = z.object({ name: z.string().trim().max(64).nullable() }).strict()
const verbsBody = z.object({ verbs: z.array(z.unknown()).max(20) }).strict()

type Vars = { Variables: AuthVariables & { teamId: string } }

/** Only the person signed in to the app manages their Linear accounts; tokens never self-grant. */
const personOnly = createMiddleware<Vars>(async (c, next) => {
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('previewConversationOwnerUserId') ||
    c.get('previewCredentialLimit')
  ) {
    throw new AppError(403, 'linear_not_allowed', 'Only the person, in the app, can do this')
  }
  await next()
})

const requireEnabled = createMiddleware(async (_c, next) => {
  requireLinear()
  await next()
})

/** A person's own Linear accounts in a team: connect with a key, name, read. */
export function createLinearRoutes(deps: LinearDeps = {}) {
  const team = new Hono<Vars>()

  team.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  team.use('*', personOnly)

  const owner = async (c: { get: (key: 'teamId' | 'userId') => string }): Promise<Owner> => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const membership = await currentEntry(teamId, userId)

    if (membership === null) throw new AppError(403, 'forbidden', 'Only a member of this team')
    const member = await getTeamMembership(userId, teamId)

    return { teamId, userId, membership, teamRole: member?.role }
  }

  team.get('/', async (c) => c.json(await linearStatus(await owner(c))))

  team.use('/task/*', requireEnabled)
  team.use(
    '/task/*',
    bodyLimit({
      maxSize: 20_000,
      onError: () => {
        throw new AppError(413, 'payload_too_large', 'The task request is too large')
      },
    }),
  )
  team.post('/task/preview', zv('json', taskPreviewInput), async (c) =>
    c.json(
      await previewLinearTask(
        await currentTaskOwner(c.get('teamId'), c.get('userId')),
        c.req.valid('json'),
        deps,
      ),
    ),
  )
  team.post('/task/confirm', zv('json', taskConfirmInput), async (c) =>
    c.json(
      await confirmLinearTask(
        await currentTaskOwner(c.get('teamId'), c.get('userId')),
        c.req.valid('json'),
        deps,
      ),
    ),
  )

  team.use('/keys', requireEnabled)
  team.use('/keys/*', requireEnabled)
  team.use('/accounts', requireEnabled)
  team.use('/accounts/*', requireEnabled)

  team.post('/keys', zv('json', keyBody), async (c) =>
    c.json(await connectAccount(await owner(c), c.req.valid('json').key, deps), 201),
  )

  team.patch('/keys/:id', zv('json', nameBody), async (c) =>
    c.json(await renameAccount(await owner(c), c.req.param('id'), c.req.valid('json').name)),
  )

  team.delete('/keys/:id', async (c) => {
    await disconnectAccount(await owner(c), c.req.param('id'))

    return c.body(null, 204)
  })

  team.put('/accounts/:accountId/bots/:botId', zv('json', verbsBody), async (c) =>
    c.json(
      await setAccountBot(
        await owner(c),
        c.req.param('accountId'),
        c.req.param('botId'),
        c.req.valid('json').verbs,
      ),
    ),
  )

  team.put('/accounts/:accountId/new-bots', zv('json', verbsBody), async (c) =>
    c.json(await setNewBots(await owner(c), c.req.param('accountId'), c.req.valid('json').verbs)),
  )

  return { team }
}

export const linearRoutes = createLinearRoutes()
