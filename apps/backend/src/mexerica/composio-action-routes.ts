import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { markGoogleRead } from '@/mexerica/chrome-extension/web-lock'
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { pluginsBrandText } from './brand'
import { chatConnectAvailable, connectsBy } from './chat-connect'
import {
  actionSlug,
  classifyTool,
  createCatalogActions,
  resolveCatalogBot,
} from './composio-actions'
import { actionTags, createComposioCatalog } from './composio-catalog'
import { namedViews } from './composio-connection-views'
import { catalogDiagnostic } from './composio-diagnostics'
import { restrictedCatalogTool } from './composio-restricted-tools'
import { decideConnectionAction, policyGrantsAny } from './connection-policy'
import { resolveLanguage } from './error-copy'
import { boundedCatalogMailResult } from './mail-catalog-result'
import { serviceWarning } from './outside-check/service-reply'

import type { CatalogBot } from './composio-actions'
import type { ComposioConnection } from './composio-connections'
import type { TeamAuthVariables } from '@/middleware/auth'

type Flags = {
  mexericaComposioCatalog: boolean
  mexericaConnectionNames: boolean
  mexericaChatConnect?: boolean
  composio: { apiKey?: string }
}
type Variables = TeamAuthVariables & { catalogBot: CatalogBot; conversationAgent?: unknown }

const connectionId = z.string().min(1).max(64)
const searchBody = z
  .object({ connection: connectionId.optional(), query: z.string().trim().min(1).max(200) })
  .strict()
const servicesQuery = z.object({ q: z.string().trim().min(1).max(120) }).strict()
const executeBody = z
  .object({
    connection: connectionId.optional(),
    action: actionSlug,
    arguments: z.record(z.string(), z.unknown()).default({}),
  })
  .strict()

/**
 * The services a person asked to connect from the chat, with the connections of each this bot
 * may already use: only slugs, names and how each connects, never a config.
 */
function chatConnectServices(
  found: { slug: string; name: string; authState: string }[],
  granted: { id: string; name: string; toolkit: string }[],
) {
  return {
    version: 1 as const,
    services: found.slice(0, 10).map((service) => ({
      slug: service.slug,
      name: service.name,
      connects: connectsBy(service.authState),
      connections: granted
        .filter((connection) => connection.toolkit === service.slug)
        .map(({ id, name }) => ({ id, name })),
    })),
  }
}

export function createComposioActionRoutes(
  flags: Flags = config.byos,
  deps: {
    resolveBot?: (authorization: string, path?: string) => Promise<CatalogBot>
    actions?: ReturnType<typeof createCatalogActions>
    catalog?: Pick<ReturnType<typeof createComposioCatalog>, 'listActions'>
    services?: Pick<ReturnType<typeof createComposioCatalog>, 'listServices'>
  } = {},
) {
  const resolveBot = deps.resolveBot ?? resolveCatalogBot
  const actions = deps.actions ?? createCatalogActions()
  let shared: ReturnType<typeof createComposioCatalog> | undefined
  const catalog = deps.catalog ?? (shared ??= createComposioCatalog())
  const services = deps.services ?? shared ?? createComposioCatalog()
  const app = new Hono<{ Variables: Variables }>()

  app.use(
    '*',
    createMiddleware<{ Variables: Variables }>(async (c, next) => {
      if (!flags.mexericaComposioCatalog || !flags.composio.apiKey?.trim()) {
        throw new AppError(
          404,
          'composio_catalog_disabled',
          'The Composio catalog is not available',
        )
      }
      if (!c.get('conversationAgent')) {
        throw new AppError(403, 'forbidden', 'Only an agent conversation can run catalog actions')
      }
      if (c.req.path.endsWith('/services') && !chatConnectAvailable(flags)) {
        throw new AppError(
          404,
          'chat_connect_disabled',
          'Connecting from the chat is not available',
        )
      }
      const bot = await resolveBot(c.req.header('Authorization') ?? '', c.req.path)

      if (bot.teamId !== c.req.param('teamId')) {
        throw new AppError(403, 'forbidden', 'This conversation token is not valid for this team')
      }
      c.set('catalogBot', bot)
      c.header('Cache-Control', 'no-store')
      await next()
    }),
  )

  const describe = async (bot: CatalogBot, rows: ComposioConnection[]) =>
    (await namedViews(bot.ownerUserId, rows, flags.mexericaConnectionNames)).map((view) => ({
      id: view.id,
      name: view.displayName,
      service: view.serviceName,
      toolkit: view.toolkit,
      identity: view.identity,
      status: view.status,
    }))

  async function required(bot: CatalogBot, toolkit?: string): Promise<never> {
    throw new AppError(
      409,
      'composio_connection_required',
      'Name the connection to use; the server never picks one',
      { connections: await describe(bot, await actions.granted(bot, toolkit)) },
    )
  }

  const named = async (bot: CatalogBot, connection: ComposioConnection) => {
    const [view] = await describe(bot, [connection])

    return { id: view!.id, name: view!.name, service: view!.service }
  }

  app.get('/connections', async (c) => {
    const bot = c.get('catalogBot')

    return c.json({
      version: 1 as const,
      connections: await describe(bot, await actions.granted(bot)),
    })
  })

  app.get('/services', zv('query', servicesQuery), async (c) => {
    const bot = c.get('catalogBot')

    await actions.rateLimit(bot)

    return c.json(
      chatConnectServices(
        (await services.listServices({ q: c.req.valid('query').q })).items,
        await describe(bot, await actions.granted(bot)),
      ),
    )
  })

  app.post('/search', zv('json', searchBody), async (c) => {
    const bot = c.get('catalogBot')
    const body = c.req.valid('json')

    if (!body.connection) return required(bot)
    await actions.rateLimit(bot)
    const { connection, policy } = await actions.reachableWithPolicy(bot, body.connection)
    const restricted = restrictedCatalogTool(connection)

    if (restricted) {
      const { allowed } = decideConnectionAction(policy, { effects: ['read'], verified: true })

      return c.json({
        connection: await named(bot, connection),
        actions: allowed ? [{ ...restricted, name: restricted.slug }] : [],
      })
    }
    const page = await catalog.listActions(connection.toolkit, { q: body.query })
    // Filter the shared page for this request only. Execution independently checks the exact tool.
    let unclassified = false
    const matches = page.items.filter((item) => {
      const effects = classifyTool(item[actionTags])
      const decision = decideConnectionAction(policy, { effects, verified: true })

      if (!decision.allowed && decision.reason === 'unclassified') unclassified = true

      return decision.allowed
    })
    const warnings: string[] = []

    if (matches.length === 0 && page.items.length > 0) {
      if (unclassified)
        warnings.push('Some matches could not be classified for the selected permissions.')
      if (page.nextCursor && policyGrantsAny(policy))
        warnings.push('Allowed actions may appear on later pages. Refine your search.')
    }

    return c.json({
      connection: await named(bot, connection),
      actions: matches.slice(0, 10).map(({ slug, name, description }) => ({
        slug,
        name,
        description: description.slice(0, 300),
      })),
      ...(warnings.length ? { warning: warnings.join(' ') } : {}),
    })
  })

  app.get('/actions/:action', async (c) => {
    const bot = c.get('catalogBot')
    const slug = actionSlug.parse(c.req.param('action'))
    const id = c.req.query('connection')

    await actions.rateLimit(bot)
    if (!id) return required(bot, (await actions.tool(slug)).toolkit.slug)
    const connection = await actions.reachable(bot, connectionId.parse(id))
    const restricted = restrictedCatalogTool(connection)

    if (restricted) {
      if (slug !== restricted.slug) {
        throw new AppError(403, 'connection_policy_denied', 'This action is not allowed')
      }

      return c.json({
        connection: await named(bot, connection),
        action: {
          ...restricted,
          name: restricted.slug,
          inputSchema: restricted.inputSchema ?? { type: 'object', additionalProperties: false },
        },
      })
    }
    const action = await actions.tool(slug)

    if (action.toolkit.slug !== connection.toolkit) {
      throw new AppError(
        400,
        'composio_action_wrong_service',
        'This action belongs to another service than the connection',
      )
    }

    return c.json({
      connection: await named(bot, connection),
      action: {
        slug: action.slug,
        name: action.name === undefined ? action.slug : pluginsBrandText(action.name),
        description: pluginsBrandText(action.description ?? ''),
        inputSchema: action.input_parameters ?? {},
      },
    })
  })

  app.post('/execute', zv('json', executeBody), async (c) => {
    const bot = c.get('catalogBot')
    const body = c.req.valid('json')

    if (!body.connection) {
      await actions.rateLimit(bot)

      return required(bot, (await actions.tool(body.action)).toolkit.slug)
    }
    const locale = resolveLanguage({
      atlasLocale: c.req.header('X-Atlas-Locale'),
      acceptLanguage: c.req.header('Accept-Language'),
    })
    const done = await actions.execute(bot, {
      connection: body.connection,
      action: body.action,
      arguments: body.arguments,
      locale,
    })
    const diagnostic = done.result.successful
      ? undefined
      : catalogDiagnostic(done.connection, { category: 'outcome_unknown' }, locale)
    const result = diagnostic
      ? { successful: false, data: null, error: diagnostic.userMessage, truncated: false }
      : boundedCatalogMailResult(done)
    if (bot.claims) await markGoogleRead(bot.claims.sid, done.action.slug)
    const warning = bot.claims ? await serviceWarning(result, bot.claims, done.action.slug) : {}

    return c.json({
      connection: await named(bot, done.connection),
      action: done.action.slug,
      effects: done.effects,
      ...result,
      ...warning,
      ...(diagnostic ? { connectorDiagnostic: diagnostic } : {}),
    })
  })

  return app
}

export const composioActionRoutes = createComposioActionRoutes()
