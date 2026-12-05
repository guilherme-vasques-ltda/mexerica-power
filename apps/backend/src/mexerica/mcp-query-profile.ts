import { createHash, randomUUID } from 'node:crypto'

import { zodToJsonSchema } from 'zod-to-json-schema'

import { config } from '@/config'

import { mcpQueryTools } from './connector-query-tools'

import type { McpQueryProfile } from './connector-query-tools'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

const endpoints = {
  context7: 'https://mcp.context7.com/mcp',
  firecrawl: 'https://mcp.firecrawl.dev/v2/mcp',
} satisfies Record<McpQueryProfile, string>

export const isContext7Bearer = (header: string) => /^Bearer [A-Za-z0-9._~+/-]{8,}=*$/u.test(header)

export function isQueryProviderUrl(url: string): boolean {
  const labels = URL.parse(url)?.hostname.toLowerCase().split('.')

  while (labels?.at(-1) === '') labels.pop()
  const host = labels?.join('.')

  return host === 'mcp.context7.com' || host === 'mcp.firecrawl.dev'
}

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

  return undefined
}

export function queryProfileEnabled(profile: McpQueryProfile) {
  return (
    !config.byos.outbound.allowPrivateHosts &&
    (profile === 'context7'
      ? config.byos.mexericaMcpContext7Query
      : config.byos.mexericaMcpFirecrawlQuery)
  )
}

export function queryServerBoundary(server: TeamMcpServer) {
  if (!server.mexericaQueryRevision && !isQueryProviderUrl(server.url))
    return { kind: 'legacy' } as const
  const profile = registeredQueryProfile(server)

  if (!profile || !queryProfileEnabled(profile)) return { kind: 'blocked' } as const

  return { kind: 'query', profile, connection: mcpQueryConnection(server, profile) } as const
}

export function queryServerHandoff(server: TeamMcpServer, hasProxy: boolean) {
  const boundary = queryServerBoundary(server)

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
      JSON.stringify([1, profile, server.url, server.mexericaQueryRevision ?? server.updatedAt]),
    )
    .digest('hex')

  return `mcp:${server._id.toHexString()}:${revision}`
}

const descriptions = {
  'resolve-library-id': 'Find a Context7 library identifier',
  'query-docs': 'Read documentation from a Context7 library',
  firecrawl_search: 'Search the public web without scraping result pages',
  firecrawl_scrape: 'Read one public HTTPS page as Markdown',
} as const

export function queryMcpDeclaration(profile: McpQueryProfile) {
  return Object.entries(mcpQueryTools[profile]).map(([name, schema]) => ({
    name,
    description: descriptions[name as keyof typeof descriptions],
    inputSchema: zodToJsonSchema(schema),
  }))
}
