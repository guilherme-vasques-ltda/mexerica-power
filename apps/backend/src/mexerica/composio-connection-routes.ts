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
import { createComposioConnectionStore } from './composio-connection-flow'
import {
  COMPOSIO_NAME_PREFIX,
  composioConnectionCallbackUrl,
  composioConnections,
  composioNameSource,
  ready,
} from './composio-connections'
import { normalizeId } from './composio-departure-marks'
import { sweepComposioDepartures } from './composio-departures'
import { genericKeysEnabled } from './composio-generic-keys'
import { bindComposioProject, composioProject } from './composio-project-tools'
import { createSetupRequestRoutes } from './composio-setup-requests'
import { connectionNames } from './connection-names'

import type { ComposioConnection } from './composio-connections'
import type { TeamAuthVariables } from '@/middleware/auth'

type Flags = {
  mexericaComposioCatalog: boolean
  mexericaConnectionNames: boolean
  mexericaComposioProjectConnectors?: boolean
  mexericaComposioGenericKeys?: boolean
  composio: { apiKey?: string }
}
type Sweeps = { sweep: () => Promise<void>; departures?: () => Promise<void> }

const DESKTOP_RETURN = appLink('composio-connection')

const startBody = z
  .object({ toolkit: toolkitSlug, reconnect: z.string().min(1).max(64).optional() })
  .strict()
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

export async function namedViews(userId: string, rows: ComposioConnection[], names: boolean) {
  const byToolkit = Map.groupBy(rows, (row) => row.toolkit)
  const views = new Map<
    string,
    { displayName: string; name: string | null; number: number | null }
  >()

  for (const [toolkit, group] of byToolkit) {
    const service = `${COMPOSIO_NAME_PREFIX}${toolkit}`
    const source = names ? await composioNameSource(service, userId) : undefined

    if (source) {
      for (const view of await connectionNames(
        `personal:${userId}:${service}`,
        source.label,
        source.load,
      )) {
        const displayName =
          view.name === null && view.number !== null
            ? `${pluginsBrandText(source.label)} ${String(view.number)}`
            : view.displayName

        views.set(view.id, { displayName, name: view.name, number: view.number })
      }
    }
    for (const row of group) {
      const id = row._id.toHexString()

      if (!views.has(id)) {
        views.set(id, {
          displayName: row.identity ?? pluginsBrandText(row.serviceName),
          name: null,
          number: null,
        })
      }
    }
  }

  return rows.map((row) => {
    const id = row._id.toHexString()

    return {
      id,
      toolkit: row.toolkit,
      serviceName: pluginsBrandText(row.serviceName),
      identity: row.identity,
      status: row.status === 'active_key' ? ('active' as const) : row.status,
      createdAt: row.createdAt.toISOString(),
      ...((row.toolkit === 'sentry' || row.toolkit === 'posthog') && row.projectCandidate
        ? { project: row.projectBinding ? ('bound' as const) : ('pending' as const) }
        : {}),
      ...(row.genericKey ? { key: true as const } : {}),
      ...views.get(id)!,
    }
  })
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
    // One form for every lookup and write, so an id in another case finds the same rows.
    c.set('teamId', normalizeId(c.get('teamId')))
    c.set('userId', normalizeId(c.get('userId')))
    c.header('Cache-Control', 'no-store')
    await next()
  })

  const team = new Hono<{ Variables: TeamAuthVariables }>()

  team.use('*', requireAvailable)

  team.get('/', async (c) => {
    const userId = c.get('userId')
    const rows = await composioConnections()
      .find({ teamId: c.get('teamId'), userId })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()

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
    const { toolkit, reconnect } = c.req.valid('json')

    return c.json(
      await store.start({
        teamId: c.get('teamId'),
        userId: c.get('userId'),
        toolkit,
        ...(reconnect === undefined ? {} : { reconnect }),
        personalKey: true,
      }),
    )
  })

  team.post(
    '/start-project',
    zv('json', z.strictObject({ toolkit: z.literal('sentry') })),
    async (c) => {
      if (!flags.mexericaComposioProjectConnectors) return c.notFound()

      return c.json(
        await store.start({
          teamId: c.get('teamId'),
          userId: c.get('userId'),
          toolkit: c.req.valid('json').toolkit,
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
    await store.remove(c.get('teamId'), c.get('userId'), c.req.param('id'))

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
 * Brings the attempt indexes up to date soon after the server starts, whether or not
 * the catalog is on, and revokes attempts that expired or were stopped even when
 * nobody connects anything. Departures are finished on every tick, catalog on or off.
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
      .catch(() => undefined)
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
