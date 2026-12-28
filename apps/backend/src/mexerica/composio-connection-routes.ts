import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { config } from '@/config'
import { composioRequest } from '@/lib/composio'
import { desktopCallbackResponse } from '@/lib/desktop-callback-page'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { appLink } from './app-link'
import { pluginsBrandText } from './brand'
import { toolkitSlug } from './composio-catalog'
import { chatConnectAvailable } from './chat-connect'
import { createCatalogActions } from './composio-actions'
import { createComposioConnectionStore } from './composio-connection-flow'
import {
  COMPOSIO_NAME_PREFIX,
  composioConnectionCallbackUrl,
  composioConnections,
  ready,
} from './composio-connections'
import { sweepComposioDepartures } from './composio-departures'
import { canProbeCatalog, probeCatalogAccount } from './composio-diagnostics'
import { genericKeysEnabled } from './composio-generic-keys'
import { visibleCatalogRows } from './composio-google-migration'
import { canonicalPair } from './composio-id-case'
import { namedViews } from './composio-connection-views'
import { composioNameSource, removeNamed } from './composio-name-source'
import { createTeamConnectionRoutes } from './composio-team-connection-routes'
import { bindComposioProject, composioProject } from './composio-project-tools'
import { createSetupRequestRoutes } from './composio-setup-requests'
import { leavingAmong } from './composio-team-connections'
import { resolveLanguage } from './error-copy'
import { botAudience } from './plugins/audience'
import { botAccessChoice } from './connection-bot-access'
import { connectionNames } from './connection-names'

import type { ComposioConnection } from './composio-connections'
import type { TeamAuthVariables } from '@/middleware/auth'

type Flags = {
  mexericaChatConnect?: boolean
  mexericaComposioCatalog: boolean
  mexericaConnectionNames: boolean
  mexericaComposioProjectConnectors?: boolean
  mexericaComposioGenericKeys?: boolean
  mexericaComposioTeam?: boolean
  composio: { apiKey?: string }
}
type Sweeps = { sweep: () => Promise<void>; departures?: () => Promise<void> }

const DESKTOP_RETURN = appLink('composio-connection')

const startBody = z
  .object({
    toolkit: toolkitSlug,
    reconnect: z.string().min(1).max(64).optional(),
    bots: botAccessChoice.optional(),
  })
  .strict()
  .refine(({ reconnect, bots }) => !reconnect || !bots)
const completeBody = z
  .object({
    state: z.string().min(1).max(128),
    code: z.string().min(1).max(128),
    asNew: z.boolean().optional(),
  })
  .strict()

export function composioConnectionsAvailable(flags: Flags = config.byos) {
  return (
    flags.mexericaComposioCatalog &&
    Boolean(flags.composio.apiKey?.trim()) &&
    composioConnectionCallbackUrl() !== null
  )
}

export function createComposioConnectionRoutes(
  flags: Flags = config.byos,
  store = createComposioConnectionStore(),
) {
  const requireAvailable = createMiddleware<{ Variables: TeamAuthVariables }>(async (c, next) => {
    if (!composioConnectionsAvailable(flags)) {
      throw new AppError(
        404,
        'composio_connections_disabled',
        'Catalog connections are not available',
      )
    }
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
      throw new AppError(403, 'session_required', 'Only signed-in members can manage connections')
    }
    const owner = await canonicalPair(c.get('teamId'), c.get('userId'))

    c.set('teamId', owner.teamId)
    c.set('userId', owner.userId)
    c.header('Cache-Control', 'no-store')
    await next()
  })

  const team = new Hono<{ Variables: TeamAuthVariables }>()

  team.use('*', requireAvailable)
  team.route('/team', createTeamConnectionRoutes({ flags, store, views: namedViews }))

  team.post(
    '/:id/probe',
    zv('json', z.strictObject({ sessionId: z.string().min(1).max(160) })),
    async (c) => {
      if (!chatConnectAvailable(flags)) return c.notFound()
      const teamId = c.get('teamId')
      const userId = c.get('userId')
      const botId = c.req.valid('json').sessionId
      const stillAllowed = async () =>
        (await botAudience({ teamId, userId }, botId)) === 'owner' &&
        !(await leavingAmong([userId])).size
      const bot = { teamId, ownerUserId: userId, botId, stillAllowed }
      const actions = createCatalogActions()

      if (!(await stillAllowed())) return c.notFound()
      await actions.rateLimit(bot)
      const row = await actions.reachable(bot, c.req.param('id'))

      if (row.userId !== userId || !canProbeCatalog(row) || !(await stillAllowed()))
        return c.notFound()
      const locale = resolveLanguage({
        atlasLocale: c.req.header('X-Atlas-Locale'),
        acceptLanguage: c.req.header('Accept-Language'),
      })

      return c.json(await probeCatalogAccount(row, locale))
    },
  )

  team.get('/', async (c) => {
    const userId = c.get('userId')
    const rows = await visibleCatalogRows(c.get('teamId'), userId)

    return c.json({
      version: 1 as const,
      connections: await namedViews(userId, rows, flags.mexericaConnectionNames),
    })
  })

  team.post('/start', zv('json', startBody), async (c) => {
    const body = c.req.valid('json')

    return c.json(
      await store.start({
        teamId: c.get('teamId'),
        userId: c.get('userId'),
        toolkit: body.toolkit,
        ...(body.reconnect === undefined ? {} : { reconnect: body.reconnect }),
        ...(body.bots ? { botAccess: body.bots } : {}),
      }),
    )
  })

  team.route(
    '/setup-requests',
    createSetupRequestRoutes({
      catalog: store.catalog,
      enabled: () => genericKeysEnabled(flags),
    }),
  )

  team.post('/start-personal-key', zv('json', startBody), async (c) => {
    const { toolkit, reconnect, bots } = c.req.valid('json')

    return c.json(
      await store.start({
        teamId: c.get('teamId'),
        userId: c.get('userId'),
        toolkit,
        ...(reconnect === undefined ? {} : { reconnect }),
        ...(bots ? { botAccess: bots } : {}),
        personalKey: true,
      }),
    )
  })

  team.post(
    '/start-project',
    zv('json', z.strictObject({ toolkit: z.literal('sentry'), bots: botAccessChoice.optional() })),
    async (c) => {
      if (!flags.mexericaComposioProjectConnectors) return c.notFound()

      const { toolkit, bots } = c.req.valid('json')

      return c.json(
        await store.start({
          teamId: c.get('teamId'),
          userId: c.get('userId'),
          toolkit,
          ...(bots ? { botAccess: bots } : {}),
          projectCandidate: true,
        }),
      )
    },
  )

  team.post('/:id/project', zv('json', composioProject), async (c) => {
    if (!flags.mexericaComposioProjectConnectors) return c.notFound()
    const bound = await bindComposioProject(composioRequest, {
      teamId: c.get('teamId'),
      userId: c.get('userId'),
      id: c.req.param('id'),
      project: c.req.valid('json'),
    })

    return c.json({ id: bound._id.toHexString(), project: bound.projectBinding?.project })
  })

  team.post('/complete', zv('json', completeBody), async (c) => {
    const body = c.req.valid('json')
    const userId = c.get('userId')
    const connection = await store.complete({
      teamId: c.get('teamId'),
      userId,
      state: body.state,
      code: body.code,
      ...(body.asNew === undefined ? {} : { asNew: body.asNew }),
    })
    const [view] = await namedViews(userId, [connection], flags.mexericaConnectionNames)

    return c.json(view)
  })

  team.delete('/:id', async (c) => {
    await removeNamed(store, c.get('teamId'), c.get('userId'), c.req.param('id'))

    return c.body(null, 204)
  })

  const callback = new Hono()

  callback.get('/callback', async (c) => {
    const state = c.req.query('state') ?? ''
    const back = (params: Record<string, string>) =>
      desktopCallbackResponse(c, DESKTOP_RETURN, params)

    if (!composioConnectionsAvailable(flags) || !state || state.length > 128) {
      return back({ error: 'composio_connection_not_found' })
    }
    if (c.req.query('status') !== 'success') return back({ state, error: 'access_denied' })
    try {
      return back(await store.callback(state))
    } catch (error) {
      return back({ state, error: error instanceof AppError ? error.code : 'callback_failed' })
    }
  })

  return { team, callback }
}

const SWEEP_EVERY_MS = 5 * 60 * 1000

/**
 * Brings the attempt indexes up to date soon after the server starts, whether or not the
 * catalog is on, revokes attempts that expired or were stopped even when nobody connects
 * anything, and finishes departures on every tick, catalog on or off.
 */
export function startComposioPendingSweep(
  deps: Sweeps & { ready?: () => Promise<unknown>; flags?: Flags },
  firstAfterMs = 30_000,
) {
  const { sweep, departures = sweepComposioDepartures, flags = config.byos } = deps
  const indexes = deps.ready ?? ready
  const tick = () =>
    Promise.resolve()
      .then(indexes)
      .then(() => (composioConnectionsAvailable(flags) ? sweep() : undefined))
      .catch(() => undefined)
      .then(departures)
  const first = setTimeout(() => void tick(), firstAfterMs)
  const timer = setInterval(() => void tick(), SWEEP_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}

const defaultStore = createComposioConnectionStore()

export const composioConnectionRoutes = createComposioConnectionRoutes(config.byos, defaultStore)

startComposioPendingSweep({ sweep: defaultStore.sweep })
