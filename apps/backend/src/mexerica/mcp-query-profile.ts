import { createHash, randomUUID } from 'node:crypto'

import { z } from 'zod'

import { config } from '@/config'

import { mcpQueryTools } from './connector-query-tools'

import type { McpQueryProfile } from './connector-query-tools'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

const endpoints = {
  context7: 'https://mcp.context7.com/mcp',
  firecrawl: 'https://mcp.firecrawl.dev/v2/mcp',
  mintlify_search: 'https://www.mintlify.com/docs/mcp',
} satisfies Record<McpQueryProfile, string>

/** Mintlify's own project at the addresses its documentation and its repositories use. */
const mintlifyEndpoints: ReadonlySet<string> = new Set([
  endpoints.mintlify_search,
  'https://mintlify.mintlify.app/docs/mcp',
  'https://mintlify.mintlify.site/docs/mcp',
])
/** Those hosts, one that only redirects, and one that answers alike but no Mintlify source names. */
const mintlifyHosts = new Set([
  ...[...mintlifyEndpoints].map((url) => new URL(url).hostname),
  'mintlify.com',
  'mintlify.mintlify.dev',
])

export const isContext7Bearer = (header: string) => /^Bearer [A-Za-z0-9._~+/-]{8,}=*$/u.test(header)

function hostOf(url: string) {
  const labels = URL.parse(url)?.hostname.toLowerCase().split('.')

  while (labels?.at(-1) === '') labels.pop()

  return labels?.join('.') ?? ''
}

export function isQueryProviderUrl(url: string): boolean {
  const host = hostOf(url)

  return host === 'mcp.context7.com' || host === 'mcp.firecrawl.dev'
}

const isMintlifyUrl = (url: string) => mintlifyHosts.has(hostOf(url))

/** Unlike the profiles above, an address edited away from Mintlify is the team's own server again. */
export const mintlifyRegistrationRevision = (nextUrl: string) =>
  isMintlifyUrl(nextUrl) ? randomUUID() : undefined

export function queryRegistrationRevision(server: TeamMcpServer, nextUrl: string) {
  return server.mexericaQueryRevision ||
    isQueryProviderUrl(server.url) ||
    isQueryProviderUrl(nextUrl)
    ? randomUUID()
    : undefined
}

export function registeredQueryProfile(server: TeamMcpServer) {
  if (!Array.isArray(server.headers)) return undefined
  if (server.url === endpoints.context7) {
    const [first] = server.headers

    if (server.headers.length === 1 && first?.name.toLowerCase() === 'authorization')
      return 'context7'
  }
  if (server.url === endpoints.firecrawl && server.headers.length === 0) return 'firecrawl'
  if (mintlifyEndpoints.has(server.url) && server.headers.length === 0) return 'mintlify_search'

  return undefined
}

export function queryProfileEnabled(profile: McpQueryProfile) {
  const enabled = {
    context7: config.byos.mexericaMcpContext7Query,
    firecrawl: config.byos.mexericaMcpFirecrawlQuery,
    mintlify_search: config.byos.mexericaMcpMintlifySearch,
  } satisfies Record<McpQueryProfile, boolean>

  return !config.byos.outbound.allowPrivateHosts && enabled[profile]
}

export function queryServerBoundary(server: TeamMcpServer) {
  if (
    !server.mexericaQueryRevision &&
    !isQueryProviderUrl(server.url) &&
    !isMintlifyUrl(server.url)
  )
    return { kind: 'legacy' } as const
  const profile = registeredQueryProfile(server)

  if (!profile || !queryProfileEnabled(profile)) return { kind: 'blocked' } as const

  return { kind: 'query', profile, connection: mcpQueryConnection(server, profile) } as const
}

export const leavesMintlify = (server: TeamMcpServer, nextUrl: string) =>
  isMintlifyUrl(server.url) && !isMintlifyUrl(nextUrl)

/** What a server at Mintlify's address still needs before a Bot can search; undefined for any other. */
export function mintlifySearchState(server: TeamMcpServer) {
  if (!isMintlifyUrl(server.url)) return undefined
  if (server.headers.length > 0) return 'header'
  if (!mintlifyEndpoints.has(server.url)) return 'address'

  return queryServerBoundary(server).kind === 'query' ? 'ready' : 'off'
}

const mintlifyNotices = {
  header: 'it was added with a header. A team administrator must remove the header from it.',
  address: `its address is not accepted. A team administrator must change it to ${endpoints.mintlify_search}.`,
  off: 'the Mintlify search is off on this server.',
}

export function queryServerHandoff(server: TeamMcpServer, hasProxy: boolean) {
  const boundary = queryServerBoundary(server)
  const mintlify = mintlifySearchState(server)

  if (mintlify && mintlify !== 'ready')
    return { notice: `${server.name} was not added: ${mintlifyNotices[mintlify]}` }
  if (boundary.kind === 'blocked' || (boundary.kind === 'query' && !hasProxy)) {
    return { notice: `${server.name} was not added: this query profile requires the server proxy.` }
  }

  return boundary.kind === 'query'
    ? {
        load: () =>
          Promise.resolve({ tools: queryMcpDeclaration(boundary.profile), instructions: '' }),
      }
    : {}
}

function mcpQueryConnection(server: TeamMcpServer, profile: McpQueryProfile) {
  const revision = createHash('sha256')
    .update(
      JSON.stringify([
        1,
        profile,
        server.url,
        server.mexericaQueryRevision ?? server.mexericaMintlifyRevision ?? server.updatedAt,
      ]),
    )
    .digest('hex')

  return `mcp:${server._id.toHexString()}:${revision}`
}

const descriptions = {
  'resolve-library-id': 'Find a Context7 library identifier',
  'query-docs': 'Read documentation from a Context7 library',
  firecrawl_search: 'Search the public web without scraping result pages',
  firecrawl_scrape: 'Read one public HTTPS page as Markdown',
  search_mintlify:
    'Search the public Mintlify documentation. The query is sent to Mintlify: never include private data',
} as const

export function queryMcpDeclaration(profile: McpQueryProfile) {
  return Object.entries(mcpQueryTools[profile]).map(([name, schema]) => ({
    name,
    description: descriptions[name as keyof typeof descriptions],
    inputSchema: z.toJSONSchema(schema, { target: 'draft-07', io: 'input' }),
  }))
}
