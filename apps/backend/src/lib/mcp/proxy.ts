// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { decryptCustomMcpSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { OutboundBlockedError, pinnedFetch } from '@/lib/net/safe-outbound'
import { parseObjectId } from '@/lib/objectid'
import { enforceMcpConnectionPolicy } from '@/mexerica/connection-policy-mcp'
import { resolveLanguage } from '@/mexerica/error-copy'
import {
  checkedMcpCallId,
  checkedMcpFailure,
  checkedMcpReply,
} from '@/mexerica/mcp-call-diagnostic'
import {
  DISCOVERY_BODY_LIMIT,
  DISCOVERY_ROUTE,
  serveCatalogBridge,
} from '@/mexerica/mcp-discovery/bridge'
import { catalogSignIn } from '@/mexerica/mcp-discovery/client-capability'
import {
  APPROVAL_BODY_LIMIT,
  CATALOG_APPROVAL_ROUTE,
  serveDirectedCard,
} from '@/mexerica/mcp-discovery/directed-card-http'
import {
  catalogFetch,
  catalogForwardAllowed,
  isOrdinaryCatalogForward,
} from '@/mexerica/mcp-discovery/forward-scope'
import { runQueryMcp } from '@/mexerica/mcp-query-dispatch'
import { queryServerBoundary } from '@/mexerica/mcp-query-profile'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { mcpServerUrlReason, teamMcpServers } from './team-servers'

import type { AgentRef } from '@/lib/agents/identity'
import type { CatalogBridge } from '@/mexerica/mcp-discovery/bridge'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { AgentVars } from '@/routes/agent-sessions/shared'
import type { Context } from 'hono'

const PASSTHROUGH_REQUEST_HEADERS = [
  'content-type',
  'accept',
  'mcp-session-id',
  'mcp-protocol-version',
  'last-event-id',
] as const

const PASSTHROUGH_RESPONSE_HEADERS = ['content-type', 'mcp-session-id', 'cache-control'] as const

const MAX_PROXY_BODY_BYTES = 1024 * 1024 // 1 MiB

function tooLargeError(): AppError {
  return new AppError(413, 'payload_too_large', 'MCP proxy request body exceeds 1 MiB limit.')
}

async function readBoundedBody(req: Request, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(req.headers.get('content-length'))

  if (Number.isFinite(declared) && declared > maxBytes) throw tooLargeError()

  const stream = req.body

  if (!stream) return new Uint8Array(0)

  const reader = (stream as ReadableStream<Uint8Array>).getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  for (;;) {
    const { done, value } = await reader.read()

    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {
        // Ignore stream cancellation error once size limit is exceeded.
      })
      throw tooLargeError()
    }
    chunks.push(value)
  }

  return Buffer.concat(chunks, total)
}

export type McpProxyFetch = typeof pinnedFetch

export type TeamMcpProxyDeps = {
  fetch?: McpProxyFetch
  ordinaryTransport?: NonNullable<Parameters<typeof catalogFetch>[1]>
  getAccess?: typeof getAgentCredentialAccess
  discovery?: (request: {
    path: string
    agent: AgentRef
    teamId: string
    authorization: string | undefined
    signal: AbortSignal
  }) => Promise<CatalogBridge | undefined>
}

/**
 * Proxies one Streamable HTTP MCP request (POST / GET / DELETE) from a runtime
 * session to a team's registered remote MCP server.
 *
 * Every request is authorized against the conversation's live `mcpServerIds`
 * selection, decrypted headers are attached only on the backend, and the
 * outbound dial uses `pinnedFetch` (DNS-pinned per call, private hosts blocked
 * unless `OUTBOUND_ALLOW_PRIVATE_HOSTS` is set, and redirects refused).
 */
export function createTeamMcpProxyHandler(deps: TeamMcpProxyDeps = {}) {
  const fetchUpstream = deps.fetch ?? pinnedFetch
  const getAccess = deps.getAccess ?? getAgentCredentialAccess

  return async (c: Context<{ Variables: AgentVars & TeamAuthVariables }>) => {
    const teamId = c.get('teamId')
    const rawId = c.req.param('serverId') ?? ''

    if (rawId === CATALOG_APPROVAL_ROUTE && deps.discovery) {
      const agent = c.get('agent')
      const actor = c.get('userId')
      const signInId =
        actor === agent.userId && actor === (agent.conversationOwnerUserId ?? agent.userId)
          ? catalogSignIn(c.var, c.req.header('X-Mexerica-Mcp-Approval') === '1')
          : undefined

      return serveDirectedCard(
        { actorId: actor, teamId, sessionId: agent.sessionId, signInId },
        c.req.method,
        c.req.header('X-Mexerica-Mcp-Approval') === '1',
        () => readBoundedBody(c.req.raw, APPROVAL_BODY_LIMIT),
      )
    }
    if (rawId === DISCOVERY_ROUTE && deps.discovery) {
      if (c.req.method !== 'POST')
        return new Response(null, { status: 405, headers: { Allow: 'POST' } })
      const bridge = await deps.discovery({
        path: c.req.path,
        agent: c.get('agent'),
        teamId,
        authorization: c.req.header('Authorization'),
        signal: c.req.raw.signal,
      })

      if (!bridge)
        throw new AppError(403, 'forbidden', 'MCP catalog is not available for this turn.')

      return serveCatalogBridge(await readBoundedBody(c.req.raw, DISCOVERY_BODY_LIMIT), bridge)
    }
    const serverObjectId = parseObjectId(rawId, 'mcpServerId')
    const access = await getAccess(c.get('agent'), teamId)
    const selected = access.mcpServerIds.some(
      (id) => id.toLowerCase() === serverObjectId.toHexString(),
    )

    if (!selected) {
      throw new AppError(403, 'forbidden', 'MCP server is not selected for this conversation.')
    }

    const server = await teamMcpServers().findOne({ _id: serverObjectId, teamId })

    if (!server) {
      throw new AppError(404, 'mcp_server_not_found', 'MCP server not found.')
    }
    const boundary = queryServerBoundary(server)

    if (boundary.kind === 'blocked') {
      throw new AppError(403, 'connection_policy_denied', 'MCP query profile is unavailable.')
    }

    const blocked = mcpServerUrlReason(server.url)

    if (blocked) {
      throw new AppError(400, 'outbound_blocked', blocked)
    }

    const headers = new Headers()

    for (const name of PASSTHROUGH_REQUEST_HEADERS) {
      const value = c.req.header(name)

      if (value) headers.set(name, value)
    }

    try {
      for (const header of server.headers) {
        headers.set(header.name, decryptCustomMcpSecret(header.value))
      }
    } catch {
      throw new AppError(
        502,
        'mcp_headers_unavailable',
        'MCP server headers could not be decrypted. Re-enter them.',
      )
    }

    const method = c.req.method.toUpperCase()

    if (boundary.kind === 'query' && method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    }
    const body =
      method === 'POST' ? await readBoundedBody(c.req.raw, MAX_PROXY_BODY_BYTES) : undefined

    const forward = async (upstreamHeaders: Headers, upstreamBody: Uint8Array | undefined) => {
      if (!(await catalogForwardAllowed(serverObjectId.toHexString(), upstreamBody)))
        throw new AppError(403, 'connection_policy_denied', 'MCP approval is no longer current.')

      return forwardMcp(
        catalogFetch(fetchUpstream, deps.ordinaryTransport),
        server.url,
        method,
        upstreamHeaders,
        upstreamBody,
        boundary.kind === 'query'
          ? AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(20_000)])
          : c.req.raw.signal,
      )
    }

    if (boundary.kind === 'query') {
      return runQueryMcp({
        agent: c.get('agent'),
        server,
        boundary,
        body,
        headers,
        stillSelected: async () =>
          (await getAccess(c.get('agent'), teamId)).mcpServerIds.some(
            (id) => id.toLowerCase() === serverObjectId.toHexString(),
          ),
        forward,
      })
    }

    await enforceMcpConnectionPolicy(teamId, c.get('agent'), serverObjectId.toHexString(), body)

    if (isOrdinaryCatalogForward()) return forward(headers, body)
    const callId = checkedMcpCallId(body)

    if (callId === undefined) return forward(headers, body)
    const locale = resolveLanguage({
      atlasLocale: c.req.header('X-Atlas-Locale'),
      acceptLanguage: c.req.header('Accept-Language'),
    })

    try {
      return await checkedMcpReply(await forward(headers, body), callId, server, locale)
    } catch (error) {
      return c.json(checkedMcpFailure(callId, server, locale, error))
    }
  }
}

async function forwardMcp(
  fetchUpstream: McpProxyFetch,
  url: string,
  method: string,
  headers: Headers,
  body: Uint8Array | undefined,
  signal: AbortSignal,
): Promise<Response> {
  let upstream: Response

  try {
    upstream = await fetchUpstream(url, { method, headers, body, signal })
  } catch (err) {
    if (err instanceof AppError) throw err
    if (err instanceof OutboundBlockedError) {
      throw new AppError(err.status, 'outbound_blocked', err.message)
    }
    throw new AppError(502, 'mcp_upstream_error', 'Remote MCP server request failed.')
  }

  if (upstream.status >= 300 && upstream.status < 400) {
    await upstream.body?.cancel().catch(() => undefined)
    throw new AppError(
      502,
      'upstream_redirect_blocked',
      'Remote MCP server returned a redirect, which is not allowed.',
    )
  }

  const responseHeaders = new Headers()

  for (const name of PASSTHROUGH_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name)

    if (value) responseHeaders.set(name, value)
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  })
}
