import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { publicBackendUrl } from '@/lib/claude-code-preview/runtime-backend-url'
import { AppError } from '@/lib/errors'
import { requireAuth } from '@/middleware/auth/core'

import { chatConnectAvailable } from './chat-connect'
import { catalogQuery, createComposioCatalog, toolkitSlug } from './composio-catalog'
import { createCatalogIndex } from './composio-catalog-index'
import { keptLogoResponse } from './composio-catalog-logos'
import { catalogCounts, catalogPage, catalogPageQuery } from './composio-catalog-pages'
import { mongoCatalogStore } from './composio-catalog-store'
import { composioConnectionCallbackUrl } from './composio-connections'
import { genericKeysEnabled } from './composio-generic-keys'
import { migratedCatalogToolkits } from './composio-google-toolkits'
import { configuredPersonalKeyToolkits } from './composio-personal-key'
import { requestedToolkits } from './composio-setup-requests'
import { teamConnectionsOn } from './composio-team-connections'
import { braveInputSchema, braveToolSlug, isMcpOnlyCatalogToolkit } from './connector-query-tools'
import { officialMcpProviders } from './official-mcp/availability'

import type { CatalogStore } from './composio-catalog-store'
import type { PersonalKeyConfigs } from './composio-personal-key'
import type { AuthVariables } from '@/middleware/auth'

const requireCatalogSession = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (!c.get('sessionId')) {
    throw new AppError(403, 'session_required', 'Sign in to use the Composio catalog')
  }
  await next()
})

export function createComposioCatalogRoutes(
  flags: {
    mexericaComposioCatalog: boolean
    mexericaComposioCatalogIndex?: boolean
    mexericaComposioCatalogLogos?: boolean
    mexericaComposioCustomToolkits?: boolean
    mexericaComposioCatalogGoogledrive?: boolean
    mexericaComposioCatalogGooglecalendar?: boolean
    mexericaComposioCatalogGmail?: boolean
    mexericaComposioCatalogFigma?: boolean
    mexericaComposioCatalogTrello?: boolean
    mexericaComposioProjectConnectors?: boolean
    mexericaComposioBraveQuery?: boolean
    mexericaComposioGenericKeys?: boolean
    mexericaComposioTeam?: boolean
    mexericaConnectionNames?: boolean
    mexericaChatConnect?: boolean
    mexericaComposioPersonalKeyConfigs?: PersonalKeyConfigs
    mexericaMcpContext7Query?: boolean
    mexericaMcpFirecrawlQuery?: boolean
    mexericaMcpMintlifySearch?: boolean
    outbound?: { allowPrivateHosts: boolean }
    composio: { apiKey?: string }
  } = config.byos,
  catalog = createComposioCatalog(undefined, {
    genericKeys: () => genericKeysEnabled(flags),
    migrated: () => migratedCatalogToolkits(flags),
  }),
  requested: typeof requestedToolkits = requestedToolkits,
  listIndex = createCatalogIndex(undefined, {
    genericKeys: () => genericKeysEnabled(flags),
    migrated: () => migratedCatalogToolkits(flags),
    logoBase: () => (flags.mexericaComposioCatalogLogos ? publicBackendUrl() : undefined),
  }),
  store: CatalogStore = mongoCatalogStore(),
) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const available = () => flags.mexericaComposioCatalog && Boolean(flags.composio.apiKey?.trim())
  const connections = () => available() && composioConnectionCallbackUrl() !== null

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })

  app.get('/capabilities', requireAuth, requireCatalogSession, (c) => {
    const connections = available() && composioConnectionCallbackUrl() !== null
    const personalKey = connections
      ? configuredPersonalKeyToolkits(flags.mexericaComposioPersonalKeyConfigs)
      : []
    const mcpQueryProfiles =
      flags.outbound?.allowPrivateHosts === false
        ? [
            ...(flags.mexericaMcpContext7Query ? ['context7'] : []),
            ...(flags.mexericaMcpFirecrawlQuery ? ['firecrawl'] : []),
            ...(flags.mexericaMcpMintlifySearch ? ['mintlify_search'] : []),
          ]
        : []

    return c.json({
      ...(available()
        ? {
            composioCatalog: true,
            ...(flags.mexericaComposioCatalogIndex
              ? { composioCatalogIndex: 1, composioCatalogPages: 1, composioCatalogPreview: 1 }
              : {}),
            ...(connections ? { composioConnections: true, composioBotAccess: 1 } : {}),
            ...(connections && flags.mexericaComposioCustomToolkits
              ? { composioCustomToolkits: 1 }
              : {}),
            ...(connections && genericKeysEnabled(flags) ? { composioGenericKeys: true } : {}),
            ...(connections && flags.mexericaComposioProjectConnectors
              ? { composioProjectConnectors: true }
              : {}),
            ...(personalKey.length ? { composioHostedPersonalKey: personalKey } : {}),
            ...(flags.mexericaComposioBraveQuery && personalKey.includes('brave_search')
              ? { composioBraveQuery: true }
              : {}),
            ...(connections && chatConnectAvailable(flags) ? { chatConnect: 3 } : {}),
            ...(connections && teamConnectionsOn(flags)
              ? {
                  composioTeamConnections: 1,
                  composioTeamOwnership: 1,
                  composioTeamReconnect: 1,
                  ...(flags.mexericaConnectionNames ? { composioShareRequests: 1 } : {}),
                }
              : {}),
            ...(connections && migratedCatalogToolkits(flags).length
              ? { composioCatalogMigrated: migratedCatalogToolkits(flags) }
              : {}),
          }
        : {}),
      ...(mcpQueryProfiles.length ? { mcpQueryProfiles } : {}),
      ...(officialMcpProviders().length ? { officialMcp: officialMcpProviders() } : {}),
    })
  })

  app.get('/services', requireAuth, requireCatalogSession, async (c) => {
    if (!available()) {
      throw new AppError(404, 'composio_catalog_disabled', 'The Composio catalog is not available')
    }

    const query = catalogQuery.parse(c.req.query())
    const page =
      query.all && flags.mexericaComposioCatalogIndex
        ? await listIndex()
        : await catalog.listServices(query)

    if (!connections() || !genericKeysEnabled(flags) || !query.team) return c.json(page)
    const asked = await requested(
      c.get('userId'),
      query.team,
      page.items.filter((item) => item.authState === 'needs_setup').map((item) => item.slug),
    )

    return c.json({
      ...page,
      items: page.items.map((item) =>
        asked.has(item.slug) ? { ...item, setupRequested: true } : item,
      ),
    })
  })

  const keptCatalog = async () => {
    if (!available() || !flags.mexericaComposioCatalogIndex) {
      throw new AppError(404, 'composio_catalog_disabled', 'The Composio catalog is not available')
    }

    return (await listIndex()).items
  }

  app.get('/counts', requireAuth, requireCatalogSession, async (c) => {
    const query = catalogPageQuery.parse(c.req.query())

    return c.json(catalogCounts(await keptCatalog(), query, genericKeysEnabled(flags)))
  })

  app.get('/pages', requireAuth, requireCatalogSession, async (c) => {
    const query = catalogPageQuery.parse(c.req.query())

    return c.json(catalogPage(await keptCatalog(), query, genericKeysEnabled(flags)))
  })

  // A kept logo, public like the provider's own logo address it stands in for: an image tag
  // loads it without a session. Its address carries the version, so it is cached for good.
  app.get('/logos/:slug', async (c) => {
    const slug = toolkitSlug.safeParse(c.req.param('slug'))
    const on =
      available() && flags.mexericaComposioCatalogIndex && flags.mexericaComposioCatalogLogos
    const logo = on && slug.success ? await store.readLogo(slug.data) : null

    if (!logo) throw new AppError(404, 'composio_catalog_logo_not_found', 'Logo not found')

    return keptLogoResponse(logo)
  })

  app.get('/services/:slug/actions', requireAuth, requireCatalogSession, async (c) => {
    if (!available()) {
      throw new AppError(404, 'composio_catalog_disabled', 'The Composio catalog is not available')
    }

    const slug = toolkitSlug.parse(c.req.param('slug'))
    const { q, cursor } = catalogQuery.parse(c.req.query())

    if (isMcpOnlyCatalogToolkit(slug)) return c.json({ items: [], nextCursor: null })
    if (slug === 'brave_search') {
      const enabled =
        flags.mexericaComposioBraveQuery &&
        configuredPersonalKeyToolkits(flags.mexericaComposioPersonalKeyConfigs).includes(slug)
      const name = 'Search the public web index'
      const match = !q || `${name} ${braveToolSlug}`.toLowerCase().includes(q.toLowerCase())

      return c.json({
        items:
          enabled && match && !cursor
            ? [{ slug: braveToolSlug, name, description: name, inputSchema: braveInputSchema }]
            : [],
        nextCursor: null,
      })
    }

    return c.json(await catalog.listActions(slug, { q, cursor }))
  })

  return app
}
