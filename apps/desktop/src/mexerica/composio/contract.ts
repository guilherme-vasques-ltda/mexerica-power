/* eslint-disable max-lines -- the file was at the limit; the server filing adds two lines */
import { parseAtlasError } from '../../api/errors.ts'
import { pluginsBrandText } from '../brand.ts'

export { catalogPageSearch, parseCatalogCounts } from './pages-contract.ts'
export type { CatalogPageQuery } from './pages-contract.ts'

export type CatalogAuthState = 'composio_managed' | 'personal_key' | 'needs_setup'

export type CatalogService = {
  slug: string
  name: string
  description: string
  logoUrl: string | null
  authState: CatalogAuthState
  category?: string
  /** The server says this member already asked for the service to be set up. */
  setupRequested?: true
}

/** The theme the server says a logo disappears on; an older server's address names none. */
export const logoTone = (logoUrl: string) => URL.parse(logoUrl)?.searchParams.get('tone')

export type CatalogPage = { items: CatalogService[]; nextCursor: string | null }

export type CatalogConnection = {
  id: string
  toolkit: string
  serviceName: string
  status: 'active' | 'needs_reconnect'
  displayName: string
  name: string | null
  number: number | null
  project?: 'pending' | 'bound'
  /** Connected with the member's own key: it reconnects through the key flow. */
  key?: true
  /** The account in the service, when the server shows it, to tell accounts of one service apart. */
  identity?: string | null
  /** False when the server says the row stays private; absent on an older server. */
  shareable?: boolean
  /** The member's own Google record this row was moved from; absent on an older server. */
  olderRecord?: string
}

export type CatalogCapabilities = {
  catalog: boolean
  connections: boolean
  /** The chat connect card's version; absent on a server that has none, which gets plain questions. */
  chatConnect?: number
  projectConnectors?: true
  /** Services that take the member's own key connect here, and setup can be requested. */
  genericKeys?: true
  personalKeys?: ('posthog' | 'brave_search')[]
  braveQuery?: true
  mcpQueryProfiles?: ('context7' | 'firecrawl' | 'mintlify_search')[]
  /**
   * Team connections and share requests (MEP-96), who shared each one and reconnecting a stopped
   * one in place; an older server announces none of them.
   */
  teamConnections?: true
  shareRequests?: true
  teamOwnership?: true
  teamReconnect?: true
  /** The server keeps the whole catalog and sends it in one list (`?all=1`). */
  index?: true
  /** The server sends the catalog a page at a time by category, and every category's count. */
  pages?: true
  /** With `pages`, the first few services of every category in one answer (`per`). */
  preview?: true
  /** The owner says which Bots use an account before it connects, and changes it for all at once. */
  botAccess?: true
}

export const queryCatalogCards = [
  { id: 'sentry', name: 'Sentry' },
  { id: 'posthog', name: 'PostHog' },
  { id: 'brave_search', name: 'Brave Search' },
  { id: 'context7', name: 'Context7' },
  { id: 'firecrawl', name: 'Firecrawl' },
] as const

const queryMcpSlugs = new Set([
  'context7',
  'context7_mcp',
  'firecrawl',
  'firecrawl_mcp',
  'sentry_mcp',
  'posthog_mcp',
])

/** Every slug the grid shows as a read-only card of its own. */
export const queryCatalogSlugs = [...queryMcpSlugs, ...queryCatalogCards.map(({ id }) => id)]

export const isQueryCatalogCard = (slug: string) =>
  queryMcpSlugs.has(slug) || queryCatalogCards.some(({ id }) => id === slug)

export type CatalogProject =
  | { toolkit: 'sentry'; organization: string; projectId: string }
  | { toolkit: 'posthog'; region: 'us' | 'eu'; projectId: string }

/**
 * What the main process reports after the browser returns to the app. `teamId` is the team that
 * started the flow; a result without it belongs to no known flow.
 */
export type CatalogWaitingChoice = { state: string; toolkit: string; reconnect?: string }

export type CatalogConnectionResult =
  | { state: string; teamId: string; connection: CatalogConnection }
  | { state: string | null; teamId?: string; error: string }

const AUTH_STATES = new Set<string>(['composio_managed', 'personal_key', 'needs_setup'])
const SLUG = /^[a-z0-9_-]{1,100}$/u
const OBJECT_ID = /^[0-9a-f]{24}$/u

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** An old server answers 404 on the capabilities route: no catalog, nothing is shown. */
export function parseCatalogCapabilities(value: unknown): CatalogCapabilities {
  const body = record(value)
  const catalog = body?.composioCatalog === true
  const connections = catalog && body?.composioConnections === true
  const hosted: unknown = body?.composioHostedPersonalKey
  const mcp: unknown = body?.mcpQueryProfiles
  const chatConnect = body?.chatConnect
  const personalKeys = (['posthog', 'brave_search'] as const).filter(
    (toolkit) => connections && Array.isArray(hosted) && hosted.includes(toolkit),
  )
  const teamConnections = connections && body?.composioTeamConnections === 1
  const mcpQueryProfiles = (['context7', 'firecrawl', 'mintlify_search'] as const).filter(
    (profile) => Array.isArray(mcp) && mcp.includes(profile),
  )

  return {
    catalog,
    connections,
    ...(connections && body?.composioProjectConnectors === true ? { projectConnectors: true } : {}),
    ...(connections && body?.composioGenericKeys === true ? { genericKeys: true } : {}),
    ...(personalKeys.length ? { personalKeys } : {}),
    ...(personalKeys.includes('brave_search') && body?.composioBraveQuery === true
      ? { braveQuery: true }
      : {}),
    ...(mcpQueryProfiles.length ? { mcpQueryProfiles } : {}),
    ...(teamConnections ? { teamConnections: true } : {}),
    ...(connections && body?.composioBotAccess === 1 ? { botAccess: true } : {}),
    ...(catalog && body?.composioCatalogIndex === 1 ? { index: true } : {}),
    ...(connections && body?.composioCatalogPages === 1 ? { pages: true } : {}),
    ...(connections && body?.composioCatalogPages === 1 && body?.composioCatalogPreview === 1
      ? { preview: true }
      : {}),
    ...(teamConnections && body?.composioShareRequests === 1 ? { shareRequests: true } : {}),
    ...(teamConnections && body?.composioTeamOwnership === 1 ? { teamOwnership: true } : {}),
    ...(teamConnections && body?.composioTeamReconnect === 1 ? { teamReconnect: true } : {}),
    ...(connections &&
    typeof chatConnect === 'number' &&
    Number.isSafeInteger(chatConnect) &&
    chatConnect > 0
      ? { chatConnect }
      : {}),
  }
}

export const catalogSlug = (toolkit: string) => SLUG.test(toolkit)

export function catalogStartRoute(
  toolkit: string,
  caps?: CatalogCapabilities,
  reconnect?: string,
  authState?: CatalogAuthState,
) {
  if (!SLUG.test(toolkit) || queryMcpSlugs.has(toolkit)) return null
  if (toolkit === 'sentry') return caps?.projectConnectors && !reconnect ? 'start-project' : null
  if (toolkit === 'posthog')
    return caps?.projectConnectors && caps.personalKeys?.includes('posthog')
      ? 'start-personal-key'
      : null
  if (toolkit === 'brave_search') return caps?.braveQuery ? 'start-personal-key' : null
  if (authState === 'personal_key') return caps?.genericKeys ? 'start-personal-key' : null

  return 'start'
}

export function catalogProject(value: unknown): CatalogProject | null {
  const input = record(value)

  if (!input || typeof input.projectId !== 'string' || !/^[1-9]\d{0,19}$/u.test(input.projectId))
    return null
  if (
    input.toolkit === 'sentry' &&
    typeof input.organization === 'string' &&
    input.organization.length <= 80 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(input.organization)
  )
    return { toolkit: 'sentry', organization: input.organization, projectId: input.projectId }
  if (input.toolkit === 'posthog' && (input.region === 'us' || input.region === 'eu'))
    return { toolkit: 'posthog', region: input.region, projectId: input.projectId }

  return null
}

function catalogService(value: unknown): CatalogService | null {
  const row = record(value)

  if (
    !row ||
    typeof row.slug !== 'string' ||
    !SLUG.test(row.slug) ||
    typeof row.name !== 'string' ||
    typeof row.description !== 'string' ||
    typeof row.authState !== 'string' ||
    !AUTH_STATES.has(row.authState)
  ) {
    return null
  }
  const logo = typeof row.logoUrl === 'string' ? URL.parse(row.logoUrl) : null

  return {
    slug: row.slug,
    name: pluginsBrandText(row.name),
    description: pluginsBrandText(row.description),
    logoUrl: logo?.protocol === 'https:' ? logo.href : null,
    authState: row.authState as CatalogAuthState,
    ...(typeof row.category === 'string' ? { category: row.category } : {}),
    ...(row.setupRequested === true ? { setupRequested: true as const } : {}),
  }
}

export function parseCatalogPage(value: unknown): CatalogPage {
  const body = record(value)
  const items = Array.isArray(body?.items) ? body.items : []

  return {
    items: items.flatMap((row) => {
      const parsed = catalogService(row)

      return parsed ? [parsed] : []
    }),
    nextCursor: typeof body?.nextCursor === 'string' ? body.nextCursor : null,
  }
}

function catalogConnection(value: unknown): CatalogConnection | null {
  const row = record(value)

  if (
    !row ||
    typeof row.id !== 'string' ||
    typeof row.toolkit !== 'string' ||
    !SLUG.test(row.toolkit) ||
    typeof row.serviceName !== 'string' ||
    (row.status !== 'active' && row.status !== 'needs_reconnect') ||
    typeof row.displayName !== 'string' ||
    !(row.name === null || row.name === undefined || typeof row.name === 'string') ||
    !(
      row.number === null ||
      row.number === undefined ||
      (typeof row.number === 'number' && Number.isSafeInteger(row.number) && row.number > 0)
    )
  ) {
    return null
  }

  const name = typeof row.name === 'string' ? row.name : null
  const number = typeof row.number === 'number' ? row.number : null
  const serviceName = pluginsBrandText(row.serviceName)
  const isGenerated =
    name === null &&
    (number !== null || (row.displayName === row.serviceName && row.displayName !== row.identity))

  return {
    id: row.id,
    toolkit: row.toolkit,
    serviceName,
    status: row.status,
    displayName: isGenerated ? pluginsBrandText(row.displayName) : row.displayName || serviceName,
    name,
    number,
    ...(row.project === 'pending' || row.project === 'bound' ? { project: row.project } : {}),
    ...(row.key === true ? { key: true as const } : {}),
    ...(typeof row.identity === 'string' && row.identity.trim() ? { identity: row.identity } : {}),
    ...(typeof row.shareable === 'boolean' ? { shareable: row.shareable } : {}),
    ...(typeof row.olderRecord === 'string' && OBJECT_ID.test(row.olderRecord)
      ? { olderRecord: row.olderRecord }
      : {}),
  }
}

export function parseCatalogConnection(value: unknown): CatalogConnection | null {
  return catalogConnection(value)
}

/** Version 1 of the list; any other version reads as "no catalog connections". */
export function parseCatalogConnections(value: unknown): CatalogConnection[] | null {
  const body = record(value)

  if (body?.version !== 1 || !Array.isArray(body.connections)) return null

  return body.connections.flatMap((row) => {
    const parsed = catalogConnection(row)

    return parsed ? [parsed] : []
  })
}

export function catalogUnavailable(error: unknown): boolean {
  const { code } = parseAtlasError(error)

  return (
    code === 'composio_catalog_disabled' ||
    code === 'composio_connections_disabled' ||
    code === 'route_not_found' ||
    code === 'not_found' ||
    code === 'session_required'
  )
}

export { catalogNameService, isComposioConnectLink } from './connect-link.ts'
export {
  catalogConnectError,
  setupRequestError,
  type CatalogConnectError,
  type SetupRequestError,
} from './connect-errors.ts'
