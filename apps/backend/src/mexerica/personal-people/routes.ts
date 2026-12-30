import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { notFound, operation } from './model'
import { createPersonalPeopleService, mongoPersonalPeople } from './store'

import type { Owner } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

type Env = { Variables: TeamAuthVariables & { personalPeopleOwner: Owner } }
type Deps = {
  enabled: (owner: Owner) => boolean
  server: string
  service: ReturnType<typeof createPersonalPeopleService>
}

export function createPersonalPeopleRoutes(
  deps: Deps = {
    enabled: ({ teamId, userId }) =>
      Boolean(config.auth.jwtSecret) &&
      config.mexericaPersonalPeople.enabled &&
      (config.mexericaPersonalPeople.pilot.size === 0 ||
        config.mexericaPersonalPeople.pilot.has(`${teamId}:${userId}`)),
    server: config.auth.publicBaseUrl,
    service: createPersonalPeopleService(mongoPersonalPeople, config.auth.jwtSecret ?? ''),
  },
) {
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    const userId = c.get('userId')

    if (
      !userId ||
      !c.get('sessionId') ||
      c.get('agentRun') ||
      c.get('cliToken') ||
      c.get('previewConversationOwnerUserId') ||
      c.get('previewCredentialLimit') ||
      c.req.header('X-Mexerica-Expected-User') !== userId
    )
      return notFound()
    const owner = { teamId: c.get('team').id, userId, server: deps.server }

    if (!deps.enabled(owner)) return notFound()
    if (new URL(c.req.url).search)
      throw new AppError(400, 'invalid_request', 'Unexpected people query parameters.')
    c.set('personalPeopleOwner', owner)
    await next()
  })

  app.get('/capability', (c) =>
    c.json({
      personalPeople: true,
      version: 1,
      personExtras: 1,
      personLog: 1,
      teamName: c.get('team').name,
    }),
  )
  app.get('/snapshot', async (c) => {
    const { people, revision } = await deps.service.snapshot(c.get('personalPeopleOwner'))

    return c.json({ revision, people: people.map(({ createdRev: _private, ...person }) => person) })
  })
  app.post('/apply', bodyLimit({ maxSize: 65_536 }), async (c) => {
    const body: unknown = await c.req.json().catch(() => null)
    const parsed = operation.safeParse(body)

    if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid people operation.')

    return c.json(await deps.service.apply(c.get('personalPeopleOwner'), parsed.data))
  })

  return app
}
