// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { decryptCustomMcpSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { OutboundBlockedError, pinnedFetch } from '@/lib/net/safe-outbound'
import { parseObjectId } from '@/lib/objectid'
import { assertPackAllowed } from '@/mexerica/bot-packs/call-guard'
import { enforceMcpConnectionPolicy } from '@/mexerica/connection-policy-mcp'
import { countTeamMcp } from '@/mexerica/connector-usage/count'
import { resolveLanguage } from '@/mexerica/error-copy'
import { checkedMcpCallId, checkedMcpFailure } from '@/mexerica/mcp-call-diagnostic'
import {
  extractMcpToolName,
  interceptMcpProxyResponse,
  negotiateInitializeBody,
} from '@/mexerica/mcp-extras/proxy-elicitation'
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
import { mcpDestinations } from '@/mexerica/destinations/mcp'
import { withCheck } from '@/mexerica/outside-check/mcp-reply'
import { readPassingTools } from '@/mexerica/outside-signals/session-tools'
import { runQueryMcp } from '@/mexerica/mcp-query-dispatch'
import { queryServerBoundary } from '@/mexerica/mcp-query-profile'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { ok, toolError } from './protocol-rpc'
import { readBoundedBody } from './proxy-body'
import { mcpServerUrlReason, teamMcpServers } from './team-servers'

import type { AgentRef } from '@/lib/agents/identity'
import type { GuardDeps } from '@/mexerica/bot-packs/call-guard'
import type { CatalogBridge } from '@/mexerica/mcp-discovery/bridge'
import type { ProxyElicitationDeps } from '@/mexerica/mcp-extras/proxy-elicitation'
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

export type McpProxyFetch = typeof pinnedFetch

export type TeamMcpProxyDeps = {
  fetch?: McpProxyFetch
  ordinaryTransport?: NonNullable<Parameters<typeof catalogFetch>[1]>
  getAccess?: typeof getAgentCredentialAccess
  packs?: GuardDeps
  elicitation?: ProxyElicitationDeps
  discovery?: (request: {
    path: string
    agent: AgentRef
    teamId: string
    authorization: string | undefined
    signal: AbortSignal
  }) => Promise<CatalogBridge | undefined>
}

/** Proxies one Streamable HTTP MCP request from a runtime session to a team's MCP server. */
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

    const send = catalogFetch(fetchUpstream, deps.ordinaryTransport, () =>
      assertPackAllowed(c.get('agent'), teamId, serverObjectId.toHexString(), deps.packs),
    )
    const forward = async (upstreamHeaders: Headers, upstreamBody: Uint8Array | undefined) => {
      if (!(await catalogForwardAllowed(serverObjectId.toHexString(), upstreamBody)))
        throw new AppError(403, 'connection_policy_denied', 'MCP approval is no longer current.')

      const signal =
        boundary.kind === 'query'
          ? AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(20_000)])
          : c.req.raw.signal

      return countTeamMcp(c.get('agent'), upstreamBody, () =>
        forwardMcp(send, server.url, method, upstreamHeaders, upstreamBody, signal),
      )
    }

    if (boundary.kind === 'query') {
      return withCheck(runQueryMcp)({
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
    const nextBody = await negotiateInitializeBody({
      body,
      agent: c.get('agent'),
      teamId,
      isInteractiveHumanTurn: deps.elicitation?.isInteractiveHumanTurn,
    })
    const callId = checkedMcpCallId(nextBody)

    if (callId === undefined && method !== 'GET')
      return readPassingTools(await forward(headers, nextBody), {
        sessionId: c.get('agent').sessionId,
        userId: c.get('agent').userId,
        server: server.name,
        body: nextBody,
        sent: headers,
        stored: server.headers,
      })
    const locale = resolveLanguage({
      atlasLocale: c.req.header('X-Atlas-Locale'),
      acceptLanguage: c.req.header('Accept-Language'),
    })

    const waiting = await mcpDestinations(nextBody, c.get('agent'), teamId, server.name)

    if (waiting && callId !== undefined) return c.json(ok(callId, toolError(waiting)))
    try {
      const upstream = await forward(headers, nextBody)

      return await withCheck(interceptMcpProxyResponse)({
        upstream,
        method,
        callId,
        toolName: extractMcpToolName(nextBody),
        server,
        teamId,
        agent: c.get('agent'),
        requestHeaders: headers,
        locale,
        signal: c.req.raw.signal,
        fetchUpstream: send,
        deps: deps.elicitation,
      })
    } catch (error) {
      if (callId === undefined) throw error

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
