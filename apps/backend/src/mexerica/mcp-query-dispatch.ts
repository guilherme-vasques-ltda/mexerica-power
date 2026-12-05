import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'
import { teamMcpServers } from '@/lib/mcp/team-servers'

import { authorizeConnectionDispatch } from './connection-policy-store'
import { queryMcpDeclaration, queryServerBoundary } from './mcp-query-profile'
import { queryMcpResponse } from './mcp-query-response'
import { parseQueryRpc } from './mcp-query-rpc'
import { openQuerySession, wrapQuerySession } from './mcp-query-session'

import type { AgentRef } from '@/lib/agents/identity'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

type Boundary = Extract<ReturnType<typeof queryServerBoundary>, { kind: 'query' }>

function denied() {
  return new AppError(403, 'connection_policy_denied', 'Only approved MCP queries are allowed')
}

export async function runQueryMcp(args: {
  agent: AgentRef
  server: TeamMcpServer
  boundary: Boundary
  body: Uint8Array | undefined
  headers: Headers
  stillSelected: () => Promise<boolean>
  forward: (headers: Headers, body: Uint8Array) => Promise<Response>
}): Promise<Response> {
  const { agent, server, boundary } = args
  const { teamId } = server

  if (
    !args.body ||
    args.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  )
    throw denied()
  const rpc = parseQueryRpc(boundary.profile, args.body)

  if (!rpc) throw denied()
  const owner = agent.conversationOwnerUserId ?? agent.userId
  const source = await credentialSourceOf(agent.sessionId)

  if (!isLiveBotOf(source, owner, teamId)) throw denied()
  const pair = { teamId, botId: source.sessionId, connection: boundary.connection }
  const audience = JSON.stringify([
    teamId,
    source.sessionId,
    agent.sessionId,
    agent.userId,
    boundary.connection,
  ])
  const headers = new Headers(args.headers)
  const session = headers.get('mcp-session-id')
  const authorization = headers.get('authorization') ?? ''

  headers.delete('last-event-id')
  if (boundary.profile === 'context7' && !/^Bearer [A-Za-z0-9._~+/-]+=*$/u.test(authorization)) {
    throw denied()
  }
  headers.set('content-type', 'application/json')
  headers.set('accept', 'application/json, text/event-stream')
  if (session) headers.set('mcp-session-id', await openQuerySession(audience, session))
  if (!(await args.stillSelected())) throw denied()
  const current = await teamMcpServers().findOne({ _id: server._id, teamId })
  const live = current && queryServerBoundary(current)
  const currentSource = await credentialSourceOf(agent.sessionId)

  if (
    live?.kind !== 'query' ||
    live.connection !== boundary.connection ||
    !isLiveBotOf(currentSource, owner, teamId) ||
    currentSource.sessionId !== source.sessionId ||
    !currentSource.credentialAccess?.mcpServerIds?.some(
      (id) => id.toLowerCase() === server._id.toHexString(),
    )
  ) {
    throw denied()
  }

  return authorizeConnectionDispatch(pair, { effects: ['read'], verified: true }, async () => {
    if (rpc.kind === 'list') {
      return Response.json(
        {
          jsonrpc: '2.0',
          id: rpc.id,
          result: { tools: queryMcpDeclaration(boundary.profile) },
        },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    const upstream = await args.forward(headers, rpc.body)
    const upstreamSession = upstream.headers.get('mcp-session-id')
    const response = await queryMcpResponse({
      response: upstream,
      profile: boundary.profile,
      expected: rpc.replies,
      batch: rpc.batch,
      protectedValues: [
        authorization,
        authorization.slice(7),
        headers.get('mcp-session-id') ?? '',
        upstreamSession ?? '',
      ],
    })

    if (upstream.ok && upstreamSession) {
      response.headers.set('mcp-session-id', await wrapQuerySession(audience, upstreamSession))
    }

    return response
  })
}
