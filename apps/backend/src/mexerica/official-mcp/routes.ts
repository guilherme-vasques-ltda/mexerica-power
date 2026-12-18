import { Hono } from 'hono'
import { z } from 'zod'

import { desktopCallbackResponse } from '@/lib/desktop-callback-page'
import { zv } from '@/lib/validate'

import { appLink } from '../app-link'

import { disconnect, listForPerson, setBots } from './connections'
import { startOfficialMcpSweep } from './departures'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import { createOfficialMcpProxyHandler } from './proxy'

import type { FlowDeps } from './grants'
import type { AgentRef } from '@/lib/agents/identity'

const DESKTOP_RETURN = appLink('official-mcp-callback')
const initiator = z.string().min(32).max(128)

const startBody = z.object({ initiator, acceptBroad: z.boolean().optional() }).strict()
const completeBody = z
  .object({ state: z.string().min(1).max(256), code: z.string().min(1).max(256), initiator })
  .strict()
const botsBody = z.object({ botIds: z.array(z.string().min(1).max(128)).max(100) }).strict()

/** A person's own sign-ins to the official MCP servers (MEP-1032), under the team. */
export function createOfficialMcpRoutes(deps: FlowDeps = {}) {
  const team = new Hono<{ Variables: { teamId: string; userId: string } }>()

  team.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })

  team.get('/', async (c) =>
    c.json({
      version: 1 as const,
      providers: await listForPerson({ teamId: c.get('teamId'), userId: c.get('userId') }),
    }),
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
          ...(body.acceptBroad === undefined ? {} : { acceptBroad: body.acceptBroad }),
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

  session.on(['POST', 'GET', 'DELETE'], '/:provider', createOfficialMcpProxyHandler(deps))

  return { team, callback, session }
}

export const officialMcpRoutes = createOfficialMcpRoutes()

startOfficialMcpSweep()
