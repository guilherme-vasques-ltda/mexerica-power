// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { decryptCustomMcpSecret } from '@/lib/byos/secrets'
import { OutboundBlockedError, resolvePublicTarget } from '@/lib/net/safe-outbound'
import {
  DECLARATION_SCAN_BYTES,
  handoffCandidate,
  planCatalogHandoff,
} from '@/mexerica/mcp-discovery/handoff'
import { temporaryDeclarationFailure } from '@/mexerica/mcp-discovery/recovery'
import { queryServerHandoff } from '@/mexerica/mcp-query-profile'

import {
  ANTIGRAVITY_DECLARATION_BUDGET,
  ANTIGRAVITY_NUPHOS_RESERVE,
  customDeclarationFits,
  declarationBytes,
} from './declaration-budget'
import { listRemoteMcpDeclaration, mcpListFailure } from './remote-declaration'
import { mcpServerUrlReason, reservedMcpServerName } from './team-servers'

import type { McpToolDeclaration } from './declaration-budget'
import type { TeamMcpServer } from './team-servers'
import type { AcpHttpMcpServer } from '@/lib/claude-code-preview/openab-acp-session'
import type { DiscoveryState } from '@/mexerica/mcp-discovery/recovery'
import type { CatalogHandoff, HandoffCandidate } from '@/mexerica/mcp-discovery/handoff'

export type ConversationMcpServers = {
  servers: AcpHttpMcpServer[]
  notices: string[]
}

export type PreviewSessionAccess = {
  mcpServers: AcpHttpMcpServer[]
  notices: string[]
  runtimeEnv?: Record<string, string>
  /** The pack catalog block for the system prompt (MEP-1574); absent unless a Bot lists packs. */
  packCatalog?: string
}

type Declaration = { tools: McpToolDeclaration[]; instructions: string; truncated?: true }

export type CustomMcpProxyTarget = {
  /** Backend mount prefix ending in `/mcp-servers` (e.g. `${mount}/mcp-servers`). */
  baseUrl: string
  /** Conversation-scoped Authorization header value (`Bearer <token>`). */
  authorization: string
}

export type AssembleMcpServersArgs = {
  selectedIds: readonly string[]
  servers: readonly TeamMcpServer[]
  /** Antigravity is the runtime that drops tools past the shared budget with no error. */
  agentRuntime?: string
  /**
   * When set, hand the runtime a backend proxy URL and the conversation bearer
   * instead of the upstream URL and decrypted secrets. Every proxied request
   * is then authorized live and dialed via `pinnedFetch` on the backend.
   */
  proxy?: CustomMcpProxyTarget
  discovery?: CatalogHandoff
  /** Classifies the host the way a dial would. Defaults to `resolvePublicTarget`. */
  checkEgress?: (url: string) => Promise<void>
  /** Reads the server's tool declaration. Defaults to a streamable-HTTP `tools/list`. */
  listDeclaration?: (input: {
    url: string
    headers: { name: string; value: string }[]
    maxBytes?: number
    protect?: (value: string) => void
  }) => Promise<Declaration>
  /** Bytes the nuphos servers already occupy. Measured when omitted on Antigravity. */
  reservedBytes?: number
  discoveryStates?: Map<string, DiscoveryState>
}

/**
 * What may be logged or stored. Header values are not part of it: they exist only on the
 * in-memory ACP config the runtime is handed.
 */
export function customMcpLogFields(
  servers: readonly AcpHttpMcpServer[],
  notices: readonly string[],
): {
  servers: { name: string; url: string; headers: string[] }[]
  notices: string[]
} {
  return {
    servers: servers.map((server) => ({
      name: server.name,
      url: server.url,
      headers: server.headers.map((header) => header.name),
    })),
    notices: [...notices],
  }
}

async function defaultEgress(url: string): Promise<void> {
  const reason = mcpServerUrlReason(url)

  if (reason) throw new OutboundBlockedError(reason, 400)
  await resolvePublicTarget(url)
}

function egressNotice(name: string, err: unknown): string {
  const reason =
    err instanceof OutboundBlockedError ? err.message : 'it is not allowed by the outbound policy'

  return `${name} was not added: ${reason}`
}

function sizeNotice(name: string, bytes: number): string {
  return (
    `${name} was not added: its tool declaration is ${String(bytes)} bytes, which would exceed ` +
    `Antigravity's ${String(ANTIGRAVITY_DECLARATION_BUDGET)}-byte MCP budget and drop other tools with no error.`
  )
}

function unreadNotice(name: string, err: unknown): string {
  return (
    `${name} was not added: its tool list could not be read: ${mcpListFailure(err)}. ` +
    'Antigravity drops tools that do not fit its budget, with no error, so an unread server is left out.'
  )
}

function openHeaders(server: TeamMcpServer): { name: string; value: string }[] | undefined {
  try {
    return server.headers.map((header) => ({
      name: header.name,
      value: decryptCustomMcpSecret(header.value),
    }))
  } catch {
    return undefined
  }
}

type ListDeclaration = NonNullable<AssembleMcpServersArgs['listDeclaration']>

const proxyUrl = (proxy: CustomMcpProxyTarget, id: string) =>
  `${proxy.baseUrl.replace(/\/$/u, '')}/${id}`

function runtimeEntry(
  server: TeamMcpServer,
  headers: { name: string; value: string }[],
  proxy: CustomMcpProxyTarget | undefined,
): AcpHttpMcpServer {
  return {
    name: server.name,
    type: 'http',
    url: proxy ? proxyUrl(proxy, server._id.toHexString()) : server.url,
    headers: proxy ? [{ name: 'Authorization', value: proxy.authorization }] : headers,
  }
}

// Antigravity shares one declaration budget across every MCP server (#4148). A server
// that does not fit is omitted; attaching it would drop other tools with no error.
async function antigravityRoom(
  server: TeamMcpServer,
  headers: { name: string; value: string }[],
  used: number,
  listDeclaration: ListDeclaration,
): Promise<{ notice?: string; used: number; state: DiscoveryState }> {
  let declared: Declaration

  try {
    declared = await listDeclaration({
      url: server.url,
      headers,
      maxBytes: Math.max(0, ANTIGRAVITY_NUPHOS_RESERVE - used),
    })
  } catch (err) {
    return {
      used,
      notice: unreadNotice(server.name, err),
      state: temporaryDeclarationFailure(err) ? 'temporary' : 'refused',
    }
  }
  const bytes = declarationBytes(declared.tools, declared.instructions)

  if (!customDeclarationFits(used, bytes))
    return { used, notice: sizeNotice(server.name, bytes), state: 'unconfirmed' }

  return {
    used: used + bytes,
    state: declared.tools.length && !declared.truncated ? 'offered' : 'unconfirmed',
  }
}

/**
 * Selected servers as ACP HTTP entries, in selection order.
 *
 * `OUTBOUND_*` applies at handoff (`resolvePublicTarget` refuses a blocked or private
 * host unless `OUTBOUND_ALLOW_PRIVATE_HOSTS` is set, omitting the server with a notice).
 * When `proxy` is set (always in `previewSessionAccess`), the runtime receives a backend
 * proxy URL and the conversation bearer rather than the upstream URL and decrypted
 * headers; the backend injects the decrypted headers and dials the upstream via
 * `pinnedFetch` on every call (DNS-pinned, redirects blocked). On Antigravity,
 * `tools/list` also goes through `pinnedFetch`.
 */
export async function assembleConversationMcpServers(
  args: AssembleMcpServersArgs,
): Promise<ConversationMcpServers> {
  const antigravity = args.agentRuntime === 'antigravity'
  const checkEgress = args.checkEgress ?? defaultEgress
  const listDeclaration =
    args.listDeclaration ??
    ((input: Parameters<ListDeclaration>[0]) =>
      listRemoteMcpDeclaration(input.url, input.headers, undefined, input.maxBytes, input.protect))
  const byId = new Map(args.servers.map((server) => [server._id.toHexString(), server]))
  const notices: string[] = []
  const servers: AcpHttpMcpServer[] = []
  const candidates: HandoffCandidate[] = []
  const complete = new Set<string>()
  const discovery = antigravity && args.proxy && args.reservedBytes !== undefined && args.discovery
  let used = antigravity ? (args.reservedBytes ?? ANTIGRAVITY_NUPHOS_RESERVE) : args.reservedBytes

  for (const id of args.selectedIds) {
    const server = byId.get(id.toLowerCase())

    if (!server) {
      notices.push(`MCP server ${id} is selected but is not registered for this team.`)
      continue
    }
    const key = server._id.toHexString()

    args.discoveryStates?.set(key, 'refused')
    const { notice, load } = queryServerHandoff(server, !!args.proxy)

    if (notice || reservedMcpServerName(server.name)) {
      notices.push(
        notice ?? `${server.name} was not added: its name is reserved for Mexerica. Rename it.`,
      )
      continue
    }
    const headers = load ? [] : openHeaders(server)

    if (!headers) {
      notices.push(
        `${server.name} was not added: its headers could not be decrypted. Re-enter them.`,
      )
      continue
    }
    try {
      if (!load) await checkEgress(server.url)
    } catch (err) {
      notices.push(egressNotice(server.name, err))
      continue
    }
    const entry = runtimeEntry(server, headers, args.proxy)

    if (discovery) {
      try {
        const protectedValues = headers.map(({ value }) => value)
        const declared: Declaration = await (load ?? listDeclaration)({
          url: server.url,
          headers,
          maxBytes: DECLARATION_SCAN_BYTES,
          protect: (value) => {
            protectedValues.push(value)
          },
        })

        candidates.push(handoffCandidate(server, entry, declared, protectedValues))
        args.discoveryStates?.set(key, 'unconfirmed')
        if (args.discoveryStates && declared.tools.length && !declared.truncated) complete.add(key)
      } catch (err) {
        notices.push(unreadNotice(server.name, err))
        if (temporaryDeclarationFailure(err)) args.discoveryStates?.set(key, 'temporary')
      }
    } else if (antigravity) {
      const room = await antigravityRoom(server, headers, used ?? 0, load ?? listDeclaration)

      args.discoveryStates?.set(key, room.state)
      if (room.notice) {
        notices.push(room.notice)
        continue
      }
      used = room.used
      servers.push(entry)
    } else {
      servers.push(entry)
    }
  }
  if (discovery && args.proxy && args.reservedBytes !== undefined) {
    const planned = planCatalogHandoff(args.reservedBytes, candidates, args.proxy, discovery)

    servers.push(...planned.servers)
    notices.push(...planned.omitted.map(({ eager, bytes }) => sizeNotice(eager.name, bytes)))
    const omitted = new Set(planned.omitted.map(({ id }) => id))

    for (const id of complete) if (!omitted.has(id)) args.discoveryStates?.set(id, 'offered')
    if (planned.notice) notices.push(planned.notice)
  }

  return { servers, notices }
}
