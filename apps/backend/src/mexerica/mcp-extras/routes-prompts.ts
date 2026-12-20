import { AppError } from '@/lib/errors'
import { mcpListFailure } from '@/lib/mcp/remote-declaration'
import { mcpServerUrlReason } from '@/lib/mcp/team-servers'
import { parseObjectId } from '@/lib/objectid'
import { queryServerBoundary } from '@/mexerica/mcp-query-profile'
import { readCappedBody } from '@/mexerica/strict-json'

import { getCachedMcpPrompts } from './prompts-client'

import type { McpExtrasRouteDeps, PromptServerScope } from './routes'
import type { ExpandedMcpPrompt, McpPromptDescriptor } from './types'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

const MAX_BODY_BYTES = 32 * 1024
const PROMPT_CONCURRENCY = 4

function decryptServerHeaders(
  server: TeamMcpServer,
  decrypt: McpExtrasRouteDeps['decryptSecret'],
): { name: string; value: string }[] {
  return server.headers.map((h) => ({ name: h.name, value: decrypt(h.value) }))
}

async function runBounded<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const next = index++

      if (next >= items.length) return
      await fn(items[next]!)
    }
  })

  await Promise.all(workers)
}

export async function listPromptsForScope(
  scope: PromptServerScope,
  deps: McpExtrasRouteDeps,
): Promise<{
  version: 1
  prompts: McpPromptDescriptor[]
  warnings: { serverId: string; serverName: string; reason: string }[]
}> {
  const objectIds = scope.mcpServerIds
    .filter((id) => /^[a-f0-9]{24}$/iu.test(id))
    .map((id) => parseObjectId(id, 'mcpServerId'))

  if (objectIds.length === 0) return { version: 1, prompts: [], warnings: [] }
  const servers = await deps.findServers(scope.teamId, objectIds)
  const prompts: McpPromptDescriptor[] = []
  const warnings: { serverId: string; serverName: string; reason: string }[] = []

  await runBounded(servers, PROMPT_CONCURRENCY, async (server) => {
    const serverId = server._id.toHexString()

    if (queryServerBoundary(server).kind !== 'legacy') return
    const blocked = mcpServerUrlReason(server.url)

    if (blocked) {
      warnings.push({ serverId, serverName: server.name, reason: blocked })

      return
    }
    let headers: { name: string; value: string }[]

    try {
      headers = decryptServerHeaders(server, deps.decryptSecret)
    } catch {
      warnings.push({ serverId, serverName: server.name, reason: 'headers_unavailable' })

      return
    }
    try {
      const listed = await getCachedMcpPrompts(
        scope.teamId,
        serverId,
        server.updatedAt.getTime(),
        () => deps.listPrompts({ serverId, serverName: server.name, url: server.url, headers }),
        deps.now(),
      )

      prompts.push(...listed)
    } catch (err) {
      warnings.push({ serverId, serverName: server.name, reason: mcpListFailure(err) })
    }
  })

  return { version: 1, prompts, warnings }
}

export async function expandPromptForScope(opts: {
  scope: PromptServerScope
  rawServerId: string
  promptName: string
  request: Request
  deps: McpExtrasRouteDeps
  parseJsonBody: (raw: Uint8Array) => Record<string, unknown>
}): Promise<{ version: 1 } & ExpandedMcpPrompt> {
  const { scope, rawServerId, promptName, request, deps, parseJsonBody } = opts
  const serverObjectId = parseObjectId(rawServerId, 'mcpServerId')
  const serverId = serverObjectId.toHexString()

  if (!promptName || promptName.length > 128) {
    throw new AppError(400, 'invalid_request', 'Invalid prompt name.')
  }
  if (!scope.mcpServerIds.some((id) => id.toLowerCase() === serverId)) {
    throw new AppError(403, 'forbidden', 'MCP server is not selected for this conversation.')
  }
  const raw = await readCappedBody(request, MAX_BODY_BYTES)

  if (!raw) throw new AppError(413, 'payload_too_large', 'Request body exceeds 32 KiB limit.')
  const body = raw.byteLength > 0 ? parseJsonBody(raw) : {}
  const rawArgs = body.arguments

  if (
    rawArgs !== undefined &&
    (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs))
  ) {
    throw new AppError(400, 'invalid_request', 'arguments must be an object.')
  }
  const [server] = await deps.findServers(scope.teamId, [serverObjectId])

  if (!server) throw new AppError(404, 'mcp_server_not_found', 'MCP server not found.')
  if (queryServerBoundary(server).kind !== 'legacy') {
    throw new AppError(
      403,
      'connection_policy_denied',
      'Prompts are not available for query profile servers.',
    )
  }
  const blocked = mcpServerUrlReason(server.url)

  if (blocked) throw new AppError(400, 'outbound_blocked', blocked)
  await deps.enforcePolicy(
    { teamId: scope.teamId, botId: scope.botId, connection: `mcp:${serverId}` },
    { effects: null, verified: true },
  )
  let headers: { name: string; value: string }[]

  try {
    headers = decryptServerHeaders(server, deps.decryptSecret)
  } catch {
    throw new AppError(502, 'mcp_headers_unavailable', 'MCP server headers could not be decrypted.')
  }
  let expanded: ExpandedMcpPrompt

  try {
    expanded = await deps.getPrompt(
      { url: server.url, headers },
      promptName,
      (rawArgs as Record<string, unknown> | undefined) ?? {},
    )
  } catch (err) {
    throw new AppError(502, 'mcp_upstream_error', mcpListFailure(err))
  }

  return { version: 1, ...expanded }
}
