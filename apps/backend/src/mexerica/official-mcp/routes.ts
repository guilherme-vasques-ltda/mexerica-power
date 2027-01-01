import { Hono } from 'hono'
import { z } from 'zod'

import { desktopCallbackResponse } from '@/lib/desktop-callback-page'
import { zv } from '@/lib/validate'

import { newBotsChoice } from '../account-bots'
import { appLink } from '../app-link'
import { notesAnswer } from '../berga/answered'
import { botAccessChoice } from '../connection-bot-access'
import { appSessionGate } from '../skill-packs/scope-gates'

import {
  disconnect,
  disconnectAccount,
  listForPerson,
  renameAccount,
  setAccountBot,
  setAccountNewBots,
  setBots,
} from './connections'
import { accessReviewBody, saveAccountAccessReview } from './access-review'
import { startOfficialMcpSweep } from './departures'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import { createOfficialMcpProxyHandler } from './proxy'
import { privateMediaRoute } from './titanos-upload-route'

import type { FlowDeps } from './grants'
import type { AgentRef } from '@/lib/agents/identity'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const DESKTOP_RETURN = appLink('official-mcp-callback')
const initiator = z.string().min(32).max(128)

const accountId = z.string().regex(/^[a-f0-9]{24}$/u)
const startBody = z
  .object({
    initiator,
    acceptBroad: z.boolean().optional(),
    privateMedia: z.literal(true).optional(),
    /** Another account; or `connection`, one of the person's accounts signed in again. */
    add: z.literal(true).optional(),
    connection: accountId.optional(),
    loopbackPort: z.number().int().min(1024).max(65_535).optional(),
    /** Who will use a new account, confirmed by the person. */
    bots: botAccessChoice.optional(),
  })
  .strict()
  .refine((body) => !(body.add && body.connection))
const renameBody = z.object({ name: z.string().max(512).nullable() }).strict()
const completeBody = z
  .object({ state: z.string().min(1).max(256), code: z.string().min(1).max(256), initiator })
  .strict()
const botsBody = z.object({ botIds: z.array(z.string().min(1).max(128)).max(100) }).strict()

/** A person's own sign-ins to the official MCP servers (MEP-1032), under the team. */
export function createOfficialMcpRoutes(deps: FlowDeps = {}) {
  const team = new Hono<{ Variables: TeamAuthVariables }>()

  team.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  // The accounts are seen and changed only by the person, in the app; Bots use their own tools.
  team.use('*', appSessionGate('your connected accounts'))

  team.get('/', async (c) =>
    c.json({
      version: 1 as const,
      providers: await listForPerson({ teamId: c.get('teamId'), userId: c.get('userId') }),
    }),
  )

  team.post(
    '/titanos/connections/:connection/bots/:botId/media/:selection/:step',
    appSessionGate('Titanos'),
    privateMediaRoute,
  )

  team.post('/:provider/start', zv('json', startBody), async (c) => {
    const body = c.req.valid('json')

    return c.json(
      await startSignIn(
        {
          teamId: c.get('teamId'),
          userId: c.get('userId'),
          provider: c.req.param('provider'),
          initiator: body.initiator,
          ...(body.privateMedia && c.get('sessionId') && !c.get('agentRun') && !c.get('cliToken')
            ? { privateMedia: true }
            : {}),
          ...(body.acceptBroad === undefined ? {} : { acceptBroad: body.acceptBroad }),
          ...(body.loopbackPort === undefined ? {} : { loopbackPort: body.loopbackPort }),
          ...(body.bots ? { botAccess: body.bots } : {}),
          ...(body.add ? { target: { kind: 'add' as const } } : {}),
          ...(body.connection
            ? { target: { kind: 'replace' as const, connectionId: body.connection } }
            : {}),
        },
        deps,
      ),
    )
  })

  team.post('/:provider/complete', zv('json', completeBody), async (c) => {
    const body = c.req.valid('json')

    return c.json(
      await completeSignIn(
        {
          teamId: c.get('teamId'),
          userId: c.get('userId'),
          provider: c.req.param('provider'),
          ...body,
        },
        deps,
      ),
    )
  })

  team.put('/:provider/bots', zv('json', botsBody), async (c) =>
    c.json(
      await setBots({
        teamId: c.get('teamId'),
        userId: c.get('userId'),
        provider: c.req.param('provider'),
        botIds: c.req.valid('json').botIds,
      }),
    ),
  )

  const account = (c: {
    get: (key: 'teamId' | 'userId') => string
    req: { param: (key: 'provider' | 'connection') => string }
  }) => ({
    teamId: c.get('teamId'),
    userId: c.get('userId'),
    provider: c.req.param('provider'),
    connection: c.req.param('connection'),
  })

  team.patch('/:provider/connections/:connection', zv('json', renameBody), async (c) =>
    c.json(await renameAccount({ ...account(c), name: c.req.valid('json').name })),
  )

  team.put('/:provider/connections/:connection/bots', zv('json', accessReviewBody), async (c) =>
    c.json(await saveAccountAccessReview({ ...account(c), ...c.req.valid('json') })),
  )

  team.put('/:provider/connections/:connection/bots/:botId', async (c) =>
    c.json(await setAccountBot({ ...account(c), botId: c.req.param('botId'), allowed: true })),
  )

  team.delete('/:provider/connections/:connection/bots/:botId', async (c) =>
    c.json(await setAccountBot({ ...account(c), botId: c.req.param('botId'), allowed: false })),
  )

  team.put('/:provider/connections/:connection/new-bots', zv('json', newBotsChoice), async (c) =>
    c.json(await setAccountNewBots({ ...account(c), allowed: c.req.valid('json').allowed })),
  )

  team.delete('/:provider/connections/:connection', async (c) =>
    c.json(await disconnectAccount(account(c), deps)),
  )

  team.delete('/:provider', async (c) =>
    c.json(
      await disconnect(
        { teamId: c.get('teamId'), userId: c.get('userId'), provider: c.req.param('provider') },
        deps,
      ),
    ),
  )

  const callback = new Hono()

  callback.get('/callback/:provider', async (c) => {
    c.header('Cache-Control', 'no-store')
    c.header('Referrer-Policy', 'no-referrer')
    const result = await finishCallback(
      c.req.param('provider'),
      {
        code: c.req.query('code'),
        state: c.req.query('state'),
        iss: c.req.query('iss'),
        error: c.req.query('error'),
      },
      deps,
    ).catch(() => ({ error: 'callback_failed' }))

    return desktopCallbackResponse(c, DESKTOP_RETURN, result)
  })

  // A conversation's calls to the servers, under the agent session's own authentication.
  const session = new Hono<{ Variables: { agent: AgentRef; teamId: string } }>()

  const proxy = createOfficialMcpProxyHandler(deps)

  session.on(['POST', 'GET', 'DELETE'], '/:provider', notesAnswer, proxy)
  session.on(['POST', 'GET', 'DELETE'], '/:provider/:connection', notesAnswer, proxy)

  return { team, callback, session }
}

export const officialMcpRoutes = createOfficialMcpRoutes()

startOfficialMcpSweep()
