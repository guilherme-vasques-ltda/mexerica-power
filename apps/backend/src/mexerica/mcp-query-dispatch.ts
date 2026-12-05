import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'
import { teamMcpServers } from '@/lib/mcp/team-servers'

import { authorizeConnectionDispatch } from './connection-policy-store'
import { queryMcpDeclaration, queryServerBoundary } from './mcp-query-profile'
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
  const source = await credentialSourceOf(agent.sessionId)

  if (!isLiveBotOf(source, agent.conversationOwnerUserId ?? agent.userId, teamId)) throw denied()
  if (
    !args.body ||
    args.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  )
    throw denied()
  const rpc = parseQueryRpc(boundary.profile, args.body)

  if (!rpc) throw denied()
  const pair = { teamId, botId: source.sessionId, connection: boundary.connection }
  const audience = JSON.stringify([teamId, source.sessionId, agent.sessionId, boundary.connection])
  const headers = new Headers(args.headers)
  const session = headers.get('mcp-session-id')

  headers.delete('last-event-id')
  if (
    boundary.profile === 'context7' &&
    !/^Bearer [A-Za-z0-9._~+/-]+=*$/u.test(headers.get('authorization') ?? '')
  ) {
    throw denied()
  }
  headers.set('content-type', 'application/json')
  headers.set('accept', 'application/json, text/event-stream')
  if (session) headers.set('mcp-session-id', await openQuerySession(audience, session))
  if (!(await args.stillSelected())) throw denied()
  const current = await teamMcpServers().findOne({ _id: server._id, teamId })
  const live = current && queryServerBoundary(current)

  if (live?.kind !== 'query' || live.connection !== boundary.connection) throw denied()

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
    const response = await args.forward(headers, rpc.body)
    const upstreamSession = response.headers.get('mcp-session-id')

    if (upstreamSession) {
      response.headers.set('mcp-session-id', await wrapQuerySession(audience, upstreamSession))
    }
    response.headers.set('cache-control', 'no-store')

    return response
  })
}
