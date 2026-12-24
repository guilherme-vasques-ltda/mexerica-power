import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { isBot, isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { OutboundBlockedError, pinnedFetch } from '@/lib/net/safe-outbound'
import { logEvent } from '@/lib/observability'

import { assertConnectorAllowed } from '../bot-packs/call-guard'
import { botSourceOf } from '../bot-topics/bot-source'
import { enforceConfiguredConnectionPolicy } from '../connection-policy-store'
import { countConnectorCall } from '../connector-usage/count'
import { catalogFetch } from '../mcp-discovery/forward-scope'

import { providerAvailable } from './availability'
import { confluenceReply } from './confluence'
import { eraseWhere } from './connections'
import { closeConnection } from './grants'
import { stillMember } from './membership'
import { checkBody } from './policy'
import { officialMcpProvider } from './providers'
import { rankAgentsReply } from './rankagents'
import { officialMcpConnections, ready } from './store'
import { studioResponse } from './titanos-studio'
import { accessTokenFor } from './tokens'

import type { GuardDeps } from '../bot-packs/call-guard'
import type { TokenDeps } from './tokens'
import type { AgentRef } from '@/lib/agents/identity'
import type { McpProxyFetch } from '@/lib/mcp/proxy'
import type { Context } from 'hono'

const REQUEST_HEADERS = [
  'content-type',
  'accept',
  'mcp-session-id',
  'mcp-protocol-version',
] as const
const RESPONSE_HEADERS = ['content-type', 'mcp-session-id', 'cache-control'] as const
const MAX_BODY_BYTES = 1024 * 1024
const UPSTREAM_TIMEOUT_MS = 120_000

async function readBody(req: Request): Promise<Uint8Array> {
  const declared = Number(req.headers.get('content-length'))
  const tooLarge = () =>
    new AppError(413, 'payload_too_large', 'MCP proxy request body exceeds 1 MiB limit.')

  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw tooLarge()
  const reader = req.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined

  if (!reader) return new Uint8Array(0)
  const chunks: Uint8Array[] = []
  let total = 0

  for (;;) {
    const { done, value } = await reader.read()

    if (done) break
    total += value.byteLength
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {})
      throw tooLarge()
    }
    chunks.push(value)
  }

  return Buffer.concat(chunks, total)
}

const refused = (id: unknown) =>
  Response.json({
    jsonrpc: '2.0',
    id: id ?? null,
    error: {
      code: -32001,
      message:
        'Mexerica blocked this request: only functions classified as read-only run on this connection.',
    },
  })

export type OfficialProxyDeps = TokenDeps & {
  upstream?: McpProxyFetch
  membership?: typeof getTeamMembership
  source?: typeof botSourceOf
  packs?: GuardDeps
}

/**
 * Who may use the account in this conversation: only its owner acting in their own
 * conversation, still in the team; under a Bot or in its private topics, only a Bot the owner
 * allowed on that account.
 * Without an account id (a session set up before several accounts), the oldest account.
 */
async function usableConnection(
  agent: AgentRef,
  teamId: string,
  providerId: string,
  accountId: string | undefined,
  deps: OfficialProxyDeps,
) {
  const owner = agent.conversationOwnerUserId ?? agent.userId

  if (agent.userId !== owner) return null
  if (!(await (deps.membership ?? getTeamMembership)(owner, teamId))) {
    // Someone who left the team keeps nothing here: revoke at the provider and remove.
    await eraseWhere({ teamId, userId: owner }, deps).catch(() => {})

    return null
  }
  if (accountId !== undefined && !/^[a-f0-9]{24}$/u.test(accountId)) return null
  const connection = await officialMcpConnections().findOne(
    {
      teamId,
      userId: owner,
      provider: providerId as never,
      ...(accountId === undefined ? {} : { _id: new ObjectId(accountId) }),
      status: officialMcpProvider(providerId)?.signInLapses
        ? { $in: ['active', 'reconnect'] }
        : 'active',
    },
    { sort: { createdAt: 1, _id: 1 } },
  )

  if (!connection) return null

  // A connection made in an earlier entry in the team ended with it.
  if (!(await stillMember(connection))) {
    await closeConnection({ _id: connection._id }, deps.fetch).catch(() => {})

    return null
  }
  const source = await (deps.source ?? botSourceOf)(agent.sessionId)

  if (!source || source.userId !== owner) return null
  const bot = isBot(source) ? source.sessionId : null

  if (bot && !connection.botIds.includes(bot)) return null

  // A topic reads what its Bot reads, less the Studio, which stays in the Bot's own conversation.
  return { connection, bot, liveBot: !source.topic && isLiveBotOf(source, owner, teamId) }
}

/**
 * The conversation's door to one official MCP server: every request is authorized again here
 * (owner, team, Bot, method and tool), the bearer is added only on the server, and the dial is
 * DNS-pinned to the provider's fixed address with redirects refused.
 */
export function createOfficialMcpProxyHandler(deps: OfficialProxyDeps = {}) {
  const upstream = deps.upstream ?? pinnedFetch

  return async (
    c: Context<{ Variables: { agent: AgentRef; teamId: string } }>,
  ): Promise<Response> => {
    const provider = officialMcpProvider(c.req.param('provider') ?? '')

    if (!provider || !providerAvailable(provider, config.mexericaOfficialMcp)) {
      throw new AppError(404, 'official_mcp_unavailable', 'This connector is not available')
    }
    const method = c.req.method.toUpperCase()

    if (method !== 'POST' && method !== 'DELETE') {
      return new Response(null, { status: 405, headers: { Allow: 'POST, DELETE' } })
    }
    await ready()
    const teamId = c.get('teamId')
    const authorize = async (account = c.req.param('connection')) => {
      const found = await usableConnection(c.get('agent'), teamId, provider.id, account, deps)

      if (found) return found
      throw new AppError(403, 'forbidden', 'This connection is not available in this conversation.')
    }
    const usable = await authorize()
    const body = method === 'POST' ? await readBody(c.req.raw) : undefined

    const studioScopes =
      config.mexericaOfficialMcp.titanosStudioRead && usable.liveBot && c.req.param('connection')
        ? usable.connection.scopes
        : []
    const check = body ? checkBody(provider, body, studioScopes) : null

    if (check) {
      if (!check.allowed) return refused(check.id)
      if (check.calls > 0 && usable.bot && !check.studio) {
        await enforceConfiguredConnectionPolicy(
          { teamId, botId: usable.bot, connection: `official-mcp:${provider.id}` },
          { effects: ['read'], verified: true },
        )
      }
    }
    // The Bot's packs are read last, after the address is resolved, so a drop or `off` made meanwhile wins.
    const send = catalogFetch(upstream, undefined, async () => {
      const account = usable.connection._id.toHexString()

      // One call here may send several requests: each one needs the account still allowed.
      if (provider.id === 'rankagents' || provider.id === 'confluence') await authorize(account)
      await assertConnectorAllowed(c.get('agent'), teamId, account, deps.packs)
    })

    const until = () =>
      AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)])
    const counted = (run: () => Promise<Response>) =>
      countConnectorCall(
        {
          userId: usable.connection.userId,
          origin: 'mcp',
          connector: provider.id,
          calls: check?.calls ?? 0,
        },
        run,
        (answer) => answer.ok,
      )

    if (provider.id === 'rankagents') {
      return counted(() =>
        rankAgentsReply({
          provider,
          connection: usable.connection,
          body,
          send,
          signal: until(),
          deps,
        }),
      )
    }
    if (provider.id === 'confluence') {
      return confluenceReply({
        provider,
        connection: usable.connection,
        owner: usable.connection.userId,
        sessionId: c.get('agent').sessionId,
        body,
        send,
        signal: AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)]),
        deps,
      })
    }
    const headers = new Headers()

    for (const name of REQUEST_HEADERS) {
      const value = c.req.header(name)

      if (value) headers.set(name, value)
    }
    headers.set('authorization', `Bearer ${await accessTokenFor(usable.connection._id, deps)}`)
    if (check?.studio) {
      const current = await usableConnection(
        c.get('agent'),
        teamId,
        provider.id,
        usable.connection._id.toHexString(),
        deps,
      )

      if (
        !current?.liveBot ||
        !current.bot ||
        current.bot !== usable.bot ||
        !current.connection.scopes.includes(check.studio.scope)
      )
        return refused(null)
      await enforceConfiguredConnectionPolicy(
        { teamId, botId: current.bot, connection: 'official-mcp:titanos' },
        { effects: ['read'], verified: true },
      )
      logEvent('info', 'titanos.studio.read', {
        teamId,
        botId: usable.bot,
        connection: usable.connection._id.toHexString(),
        operation: check.studio.name,
      })
    }
    let response: Response

    try {
      response = await counted(() =>
        send(provider.resource, { method, headers, body, signal: until() }),
      )
    } catch (error) {
      if (error instanceof OutboundBlockedError) {
        throw new AppError(error.status, 'outbound_blocked', error.message)
      }
      if (error instanceof AppError) throw error
      throw new AppError(502, 'mcp_upstream_error', 'Remote MCP server request failed.')
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {})
      throw new AppError(502, 'upstream_redirect_blocked', 'Remote MCP server returned a redirect.')
    }
    if (response.status === 401) {
      await response.body?.cancel().catch(() => {})
      throw new AppError(
        409,
        'official_mcp_reconnect',
        'Sign in again to keep using this connection',
      )
    }
    if (check?.studio) {
      return (
        (await studioResponse(response, check.studio, check.studio.id)) ?? refused(check.studio.id)
      )
    }
    const out = new Headers()

    for (const name of RESPONSE_HEADERS) {
      const value = response.headers.get(name)

      if (value) out.set(name, value)
    }

    return new Response(response.body, { status: response.status, headers: out })
  }
}
