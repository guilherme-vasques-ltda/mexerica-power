import { z } from 'zod'

import { config } from '@/config'
import { composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'

import { pluginsBrandText } from './brand'
import { catalogCategory } from './composio-catalog-categories'
import { createCustomToolkits, isCustomSlug } from './composio-custom-toolkits'
import { migratedCatalogToolkits, refusedCatalogAction } from './composio-google-toolkits'
import { isRestrictedCatalogToolkit } from './composio-project-tools'
import { PAUSED_CONNECTOR_PROVIDERS } from './connector-availability'
import { isMcpOnlyCatalogToolkit } from './connector-query-tools'

const excluded = new Set([
  'gmail',
  'googledrive',
  'googlecalendar',
  'trello',
  'figma',
  ...PAUSED_CONNECTOR_PROVIDERS,
])
const personalKeySchemes = new Set(['API_KEY', 'BEARER_TOKEN'])
const ttlMs = 60_000
const maxCachedPages = 100
const maxInFlight = 8
const pageSize = 25
const maxFillPages = 4

export const lookupSize = 1000

export const toolkitSlug = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9_-]+$/u)
const cursorSchema = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[A-Za-z0-9_+/=-]+$/u)

export const catalogQuery = z.object({
  q: z.string().trim().max(120).optional(),
  cursor: cursorSchema.optional(),
  /** `1` asks for the whole catalog in one list, when the server keeps it. */
  all: z.literal('1').optional().catch(undefined),
  /** The team the screen is open on: only the "already requested" mark reads it. */
  team: z
    .string()
    .regex(/^[0-9a-f]{24}$/u)
    .optional()
    .catch(undefined),
})
type Query = z.infer<typeof catalogQuery>

export const toolkitSchema = z.object({
  slug: toolkitSlug,
  name: z.string(),
  type: z.enum(['native', 'custom']),
  no_auth: z.boolean().optional(),
  auth_schemes: z.array(z.string()).optional(),
  composio_managed_auth_schemes: z.array(z.string()).optional(),
  meta: z.object({ description: z.string(), logo: z.string(), categories: z.unknown() }),
})

// Retain the provider hints for bot discovery without adding them to public catalog JSON.
export const actionTags = Symbol('actionTags')

const toolSchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  toolkit: z.object({ slug: toolkitSlug }),
  no_auth: z.boolean(),
  tags: z.array(z.string()).optional().catch(undefined),
  input_parameters: z.record(z.string(), z.unknown()),
})

export const pageSchema = <T>(item: z.ZodType<T, z.ZodTypeDef, unknown>, limit: number) =>
  z.object({
    items: z.array(item).max(limit),
    next_cursor: cursorSchema.nullish().transform((value) => value ?? null),
  })

type AuthState = 'composio_managed' | 'personal_key' | 'needs_setup'

const unavailable = () =>
  new AppError(503, 'composio_catalog_unavailable', 'Could not read the Composio catalog')
const serviceNotFound = () =>
  new AppError(404, 'composio_catalog_service_not_found', 'Catalog service not found')

export function service(
  row: z.infer<typeof toolkitSchema>,
  genericKeys: boolean,
  migrated: readonly string[],
) {
  const schemes = (row.auth_schemes ?? []).map((scheme) => scheme.toUpperCase())
  const managed = (row.composio_managed_auth_schemes ?? []).map((scheme) => scheme.toUpperCase())

  if (
    (excluded.has(row.slug) && !migrated.includes(row.slug)) ||
    isMcpOnlyCatalogToolkit(row.slug) ||
    row.type !== 'native' ||
    row.no_auth === true ||
    schemes.includes('NO_AUTH') ||
    managed.includes('NO_AUTH') ||
    schemes.length + managed.length === 0
  ) {
    return []
  }

  let authState: AuthState = 'needs_setup'

  if (managed.length > 0) authState = 'composio_managed'
  else if (schemes.some((scheme) => personalKeySchemes.has(scheme))) {
    // The key flow always asks for an API_KEY scheme: a service that only offers a bearer token cannot finish it.
    authState =
      genericKeys && !isRestrictedCatalogToolkit(row.slug) && !schemes.includes('API_KEY')
        ? 'needs_setup'
        : 'personal_key'
  }

  const logo = URL.parse(row.meta.logo)
  const category = catalogCategory(row.meta.categories, row.slug)

  return [
    {
      slug: row.slug,
      name: pluginsBrandText(row.name),
      description: pluginsBrandText(row.meta.description),
      logoUrl: logo?.protocol === 'https:' && !logo.username && !logo.password ? logo.href : null,
      authState,
      ...(category ? { category } : {}),
    },
  ]
}

export function createComposioCatalog(
  request = composioRequest<unknown>,
  options: { genericKeys?: () => boolean; migrated?: () => readonly string[] } = {},
) {
  const genericKeys = options.genericKeys ?? (() => config.byos.mexericaComposioGenericKeys)
  const migrated = options.migrated ?? (() => migratedCatalogToolkits())

  type Services = { items: ReturnType<typeof service>; nextCursor: string | null }
  type Actions = {
    items: {
      slug: string
      name: string
      description: string
      inputSchema: Record<string, unknown>
      [actionTags]?: string[]
    }[]
    nextCursor: string | null
  }
  const services = new Map<string, { page: Services; expires: number }>()
  const actions = new Map<string, { page: Actions; expires: number }>()
  const pendingServices = new Map<string, Promise<Services>>()
  const pendingActions = new Map<string, Promise<Actions>>()

  async function list<T, R>(
    cache: Map<string, { page: R; expires: number }>,
    pending: Map<string, Promise<R>>,
    path: string,
    schema: ReturnType<typeof pageSchema<T>>,
    project: (items: T[], cursor: string | null) => R,
  ): Promise<R> {
    const entry = cache.get(path)

    if (entry && entry.expires > Date.now()) return entry.page
    const existing = pending.get(path)

    if (existing) return existing
    if (pendingServices.size + pendingActions.size >= maxInFlight) {
      throw new AppError(503, 'composio_catalog_busy', 'The Composio catalog is busy')
    }
    const read = (async () => {
      try {
        const raw = await request('GET', path)
        const page = schema.parse(raw)
        const result = project(page.items, page.next_cursor)

        cache.delete(path)
        const oldest = cache.keys().next().value

        if (cache.size >= maxCachedPages && oldest !== undefined) cache.delete(oldest)
        cache.set(path, { page: result, expires: Date.now() + ttlMs })

        return result
      } catch (error) {
        if (error instanceof AppError && error.code === 'composio_rate_limited') {
          throw new AppError(429, 'composio_catalog_rate_limited', 'The Composio catalog is busy')
        }
        throw unavailable()
      }
    })()

    pending.set(path, read)
    try {
      return await read
    } finally {
      pending.delete(path)
    }
  }

  function listServicesPage({ q, cursor }: Query, limit = pageSize) {
    const params = new URLSearchParams({ type: 'native', limit: String(limit) })

    if (q) params.set('search', q)
    if (cursor) params.set('cursor', cursor)

    return list(
      services,
      pendingServices,
      `/toolkits?${params.toString()}`,
      pageSchema(toolkitSchema, limit),
      (rows, nextCursor) => ({
        items: rows.flatMap((row) =>
          limit === lookupSize && row.slug !== q ? [] : service(row, genericKeys(), migrated()),
        ),
        nextCursor,
      }),
    )
  }

  /** Hidden services leave a short page: keep reading until it is full or the catalog ends. */
  async function listServices(query: Query) {
    let page = await listServicesPage(query)
    const items = [...page.items]

    let nextCursor = page.nextCursor

    for (let read = 1; items.length < pageSize && nextCursor && read < maxFillPages; read++) {
      try {
        page = await listServicesPage({ q: query.q, cursor: nextCursor })
      } catch (error) {
        if (error instanceof AppError) break
        throw error
      }
      items.push(...page.items)
      nextCursor = page.nextCursor
    }

    return { items, nextCursor }
  }

  const custom = createCustomToolkits(request)

  async function findService(slug: string) {
    if (isCustomSlug(slug)) return custom.find(slug)
    if ((excluded.has(slug) && !migrated().includes(slug)) || isMcpOnlyCatalogToolkit(slug)) {
      throw serviceNotFound()
    }
    const page = await listServicesPage({ q: slug }, lookupSize)
    const found = page.items.find((row) => row.slug === slug)

    if (!found) {
      if (page.nextCursor) throw unavailable()
      throw serviceNotFound()
    }

    return found
  }

  return {
    listServices,
    findService,
    async listActions(slug: string, { q, cursor }: Query) {
      await findService(slug)
      const params = new URLSearchParams({ toolkit_slug: slug, limit: String(pageSize) })

      if (q) params.set('query', q)
      if (cursor) params.set('cursor', cursor)

      return list(
        actions,
        pendingActions,
        `/tools?${params.toString()}`,
        pageSchema(toolSchema, pageSize),
        (rows, nextCursor) => ({
          items: rows
            .filter(
              (row) =>
                row.toolkit.slug === slug && !row.no_auth && !refusedCatalogAction(slug, row.slug),
            )
            .map((row) => ({
              slug: row.slug,
              name: pluginsBrandText(row.name),
              description: pluginsBrandText(row.description),
              inputSchema: row.input_parameters,
              [actionTags]: row.tags,
            })),
          nextCursor,
        }),
      )
    },
  }
}
