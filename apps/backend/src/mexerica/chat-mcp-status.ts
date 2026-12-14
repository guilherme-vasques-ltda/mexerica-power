import { z } from 'zod'

import { decryptCustomMcpSecret } from '@/lib/byos/secrets'
import { getTeamMembership } from '@/lib/identity'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { listRemoteMcpDeclaration, pinnedPost } from '@/lib/mcp/remote-declaration'
import { mcpServerUrlReason, teamMcpServers } from '@/lib/mcp/team-servers'
import { privateHostReason } from '@/lib/net/safe-outbound'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { chatConnectAvailable } from './chat-connect'
import { decideConnectionAction } from './connection-policy'
import { mongoConnectionPolicyStore } from './connection-policy-store'
import { queryServerBoundary } from './mcp-query-profile'
import { botAudience } from './plugins/audience'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { McpPost } from '@/lib/mcp/remote-declaration'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'
import type { ConnectionPolicyStore } from './connection-policy-store'

type Access = 'selected' | 'not_selected' | 'denied'
type Dependencies = {
  allowed(ctx: PreviewToolContext): Promise<boolean>
  servers(teamId: string): Promise<TeamMcpServer[]>
  access(ctx: PreviewToolContext, server: TeamMcpServer): Promise<Access>
  policy: ConnectionPolicyStore['read']
  post: McpPost
}

const defaults: Dependencies = {
  allowed: async (ctx) =>
    (await getTeamMembership(ctx.userId, ctx.teamId))?.role === 'ADMINISTRATOR' &&
    (await botAudience(ctx, ctx.sessionId)) === 'owner',
  servers: (teamId) => teamMcpServers().find({ teamId }).toArray(),
  policy: (pair) => mongoConnectionPolicyStore.read(pair),
  async access(ctx, server) {
    const id = server._id.toHexString()
    const access = await getAgentCredentialAccess(ctx, ctx.teamId)

    if (!access.mcpServerIds.includes(id)) return 'not_selected'
    const current = await teamMcpServers().findOne(
      {
        _id: server._id,
        teamId: ctx.teamId,
        url: server.url,
        updatedAt: server.updatedAt,
      },
      { projection: { _id: 1 } },
    )

    return current ? 'selected' : 'denied'
  },
  post: pinnedPost,
}

const input = z.strictObject({
  label: z.string().min(1).max(200),
  query: z.string().trim().min(1).max(2048),
})

async function selection(
  ctx: PreviewToolContext,
  server: TeamMcpServer,
  deps: Dependencies,
): Promise<Access> {
  const access = await deps.access(ctx, server)

  if (access !== 'selected') return access
  const policy = await deps.policy({
    teamId: ctx.teamId,
    botId: ctx.sessionId,
    connection: `mcp:${server._id.toHexString()}`,
  })

  return decideConnectionAction(policy, { effects: ['read'], verified: true }).allowed
    ? 'selected'
    : 'denied'
}

async function check(ctx: PreviewToolContext, query: string, deps: Dependencies) {
  if (
    !ctx.turnKey ||
    ctx.turnOrigin !== 'user' ||
    ctx.slackThread ||
    (ctx.conversationOwnerUserId ?? ctx.userId) !== ctx.userId ||
    !(await deps.allowed(ctx))
  )
    return toolError(
      'Only the administrator in a private chat with their own Bot can check a server.',
    )

  const url = URL.parse(query)
  const name = (value: string) => value.toLowerCase().replace(/[\s_-]+/gu, '')
  const found = (await deps.servers(ctx.teamId)).filter(
    (server) =>
      server.teamId === ctx.teamId &&
      (url ? URL.parse(server.url)?.href === url.href : name(server.name) === name(query)),
  )

  if (found.length > 1) return toolResult({ status: 'ambiguous' })
  const [server] = found

  if (!server) return toolResult({ status: 'not_registered' })
  const result = (status: string) => toolResult({ status, name: server.name })

  const boundary = queryServerBoundary(server)

  if (boundary.kind === 'blocked') return result('denied')
  if (boundary.kind === 'query') return result('managed_profile')
  if (
    mcpServerUrlReason(server.url) ||
    !server.url.startsWith('https://') ||
    privateHostReason(new URL(server.url))
  )
    return result('denied')
  const access = await selection(ctx, server, deps)

  if (access !== 'selected') return result(access)
  let failure: string | undefined
  const post: McpPost = async (target, headers, body) => {
    if (
      failure ||
      !(await deps.allowed(ctx)) ||
      (await selection(ctx, server, deps)) !== 'selected'
    ) {
      failure ??= 'denied'
      throw new Error('MCP unavailable')
    }
    const reply = await deps.post(target, headers, body)

    if (reply.status === 401) failure = 'authorization_required'
    else if (reply.status === 403) failure = 'provider_denied'
    else if (reply.status < 200 || reply.status >= 300) failure = 'unavailable'

    return reply
  }

  try {
    const headers = server.headers.map((header) => ({
      name: header.name,
      value: decryptCustomMcpSecret(header.value),
    }))
    const declaration = await listRemoteMcpDeclaration(server.url, headers, post, 128 * 1024)

    return result(failure ?? (declaration.tools.length ? 'available' : 'no_tools'))
  } catch {
    return result(failure ?? 'unavailable')
  }
}

export function chatMcpStatusModule(deps?: Dependencies): PreviewToolModule {
  if (!deps && !chatConnectAvailable()) return { definitions: [], handlers: () => ({}) }

  return {
    definitions: [
      {
        name: 'check_mcp_connection',
        description:
          'Check a remote MCP by name or exact public endpoint in this private conversation. Reuse an existing selection. Only verifies tool listing, never executes an action or grants access. Do not supply credentials. If not selected, use the in-chat connect card. A 401 requires provider authorization, not another selection.',
        inputSchema: {
          type: 'object',
          properties: { label: { type: 'string' }, query: { type: 'string' } },
          required: ['label', 'query'],
          additionalProperties: false,
        },
      },
    ],
    handlers: (ctx) => ({
      check_mcp_connection: async (args) => {
        const parsed = input.safeParse(args)

        if (!parsed.success) return toolError('Give a server name or exact MCP endpoint.')

        return check(ctx, parsed.data.query, deps ?? defaults).catch(() =>
          toolResult({ status: 'unavailable' }),
        )
      },
    }),
  }
}
