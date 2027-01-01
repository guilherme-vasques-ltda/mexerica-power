import { Hono } from 'hono'

import { agentExchangesEnabled } from './availability'
import { readAgentExchange } from './read'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'

type Deps = { enabled: typeof agentExchangesEnabled; read: typeof readAgentExchange }

const ID = /^[\w-]{1,128}$/
const notFound = () => Response.json({ error: 'not_found' }, { status: 404 })

/** For the signed-in person only: an agent or a token never reads exchanges through here. */
export function createAgentExchangeRoutes(
  deps: Deps = { enabled: agentExchangesEnabled, read: readAgentExchange },
) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.use('*', async (c, next) => {
    if (
      !c.get('userId') ||
      !c.get('sessionId') ||
      c.get('agentRun') ||
      c.get('cliToken') ||
      c.get('previewConversationOwnerUserId') ||
      c.get('previewCredentialLimit') ||
      !deps.enabled(c.get('team').id)
    )
      return notFound()
    await next()
    c.res.headers.set('Cache-Control', 'private, no-store')
  })

  app.get('/capability', (c) => c.json({ agentExchanges: true }))

  app.get('/:sessionId/:peerId', async (c) => {
    const { sessionId, peerId } = c.req.param()

    if (!ID.test(sessionId) || !ID.test(peerId)) return notFound()
    const scope = { userId: c.get('userId'), teamId: c.get('team').id }
    const exchange = await deps.read(scope, sessionId, peerId)

    return exchange ? c.json(exchange) : notFound()
  })

  return app
}
