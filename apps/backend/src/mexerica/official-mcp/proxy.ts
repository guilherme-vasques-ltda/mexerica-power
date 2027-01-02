import { markGoogleRead } from '@/mexerica/chrome-extension/web-lock'
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { OutboundBlockedError, pinnedFetch } from '@/lib/net/safe-outbound'
import { logEvent } from '@/lib/observability'

import { assertConnectorAllowed } from '../bot-packs/call-guard'
import { enforceConfiguredConnectionPolicy } from '../connection-policy-store'
import { countConnectorCall } from '../connector-usage/count'
import { mcpHeldAgain } from '../destinations/mcp'
import { catalogFetch } from '../mcp-discovery/forward-scope'
import { assertPlanAllows } from '../plan-first/gate'
import { resolveLanguage } from '../error-copy'
import { checkedMcpCallId } from '../mcp-call-diagnostic'
import { guardCutReply } from '../mcp-cut-stream'

import { providerAvailable } from './availability'
import { confluenceGate, confluenceTools } from './confluence'
import { neonReply } from './neon'
import { neonEffects } from './neon-tools'
import { approveDraft } from './pilots/mailchimp-card'
import { checkBody } from './policy'
import { officialMcpProvider } from './providers'
import { rankAgentsReply } from './rankagents'
import { readBody } from './request-body'
import { sheetsAllowed, sheetsTool } from './sheets'
import { filterListedTools } from './filter-listed-tools'
import { ready } from './store'
import { studioResponse } from './titanos-studio'
import { accessTokenFor } from './tokens'
import { usableConnection } from './usable-connection'

import type { GuardDeps } from '../bot-packs/call-guard'
import type { ConnectionEffect } from '../connection-policy'
import type { NeonCardDeps } from './neon-card'
import type { UsableDeps } from './usable-connection'
import type { AgentRef } from '@/lib/agents/identity'
import type { McpProxyFetch } from '@/lib/mcp/proxy'
import type { Context } from 'hono'

const REQUEST_HEADERS = ['content-type', 'accept', 'mcp-session-id', 'mcp-protocol-version']
const RESPONSE_HEADERS = ['content-type', 'mcp-session-id', 'cache-control'] as const
const UPSTREAM_TIMEOUT_MS = 120_000

const refused = (id: unknown, hint = '') =>
  Response.json({
    jsonrpc: '2.0',
    id: id ?? null,
    error: {
      code: -32001,
      message: `Mexerica blocked this request: only functions it has classified for this service run on this connection.${hint}`,
    },
  })

export type OfficialProxyDeps = UsableDeps & {
  upstream?: McpProxyFetch
  packs?: GuardDeps
  neonCard?: NeonCardDeps
  confluenceGate?: typeof confluenceGate
  sheetsAllowed?: typeof sheetsAllowed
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
    const neon = provider.id === 'neon'
    const sheets = provider.id === 'googlesheets'
    const enforce = async (botId: string, effects: ConnectionEffect[] = ['read']) =>
      enforceConfiguredConnectionPolicy(
        { teamId, botId, connection: `official-mcp:${provider.id}` },
        { effects: neon ? neonEffects(body) : effects, verified: true },
      )

    const studioScopes =
      config.mexericaOfficialMcp.titanosStudioRead && usable.liveBot && c.req.param('connection')
        ? usable.connection.scopes
        : []
    let scopes = usable.connection.scopes
    const check = body ? checkBody(provider, body, studioScopes, scopes) : null

    if (check) {
      if (!check.allowed) return refused(check.id, provider.refusalHint)
      if (check.calls > 0)
        await assertPlanAllows(
          c.get('agent').sessionId,
          !check.writes &&
            (!neon || neonEffects(body)?.every((effect) => effect === 'read') === true),
        )
      if (check.calls > 0 && !check.studio)
        await enforce(
          usable.chooser,
          check.writes ? (sheets ? ['create'] : ['create', 'edit']) : ['read'],
        )
    }
    if (
      sheets &&
      body &&
      !(await (deps.sheetsAllowed ?? sheetsAllowed)(
        { userId: usable.connection.userId, sessionId: c.get('agent').sessionId },
        body,
        usable.connection.scopes,
      ))
    )
      return refused(JSON.parse(new TextDecoder().decode(body)).id)
    if (provider.id === 'confluence' && body) {
      const { userId } = usable.connection
      const stopped = await (deps.confluenceGate ?? confluenceGate)(
        { userId, sessionId: c.get('agent').sessionId },
        body,
        scopes,
      )

      if (stopped) return stopped
    }
    if (provider.id === 'mailchimp' && body && check?.allowed && check.writes) {
      const who = { userId: usable.connection.userId, sessionId: c.get('agent').sessionId }

      if (!(await approveDraft(who, body)))
        throw new AppError(403, 'forbidden', 'Mailchimp draft change not approved. Do not retry.')
    }
    if (body && check?.allowed && check.writes) {
      const held = await mcpHeldAgain(
        body,
        { userId: usable.connection.userId, sessionId: c.get('agent').sessionId },
        provider.id,
      )

      if (held) throw new AppError(409, 'repeat_needs_approval', held)
    }
    // The Bot's packs are read last, after the address is resolved, so a drop or `off` made meanwhile wins.
    const send = catalogFetch(upstream, undefined, async () => {
      const account = usable.connection._id.toHexString()

      // Several requests or a renewal may come first: the account, and Neon's policy, are read again.
      if (provider.id === 'rankagents' || provider.id === 'confluence') await authorize(account)
      if (provider.pilot) {
        const current = await authorize(account)

        scopes = current.connection.scopes
        if (body && !checkBody(provider, body, [], scopes).allowed)
          throw new AppError(403, 'forbidden', 'This connection no longer allows that action.')
        if (check?.allowed && check.calls)
          await enforce(current.chooser, check.writes ? ['create', 'edit'] : ['read'])
      }
      if (neon || sheets) {
        const { chooser } = await authorize(account)

        if (check?.allowed && check.calls > 0)
          await enforce(chooser, check.writes ? ['create'] : ['read'])
      }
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

    const own = { provider, connection: usable.connection, body, send, deps }

    if (neon) return counted(() => neonReply({ ...own, agent: c.get('agent'), until }))
    if (provider.id === 'rankagents') {
      return counted(() => rankAgentsReply({ ...own, signal: until() }))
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
        current.chooser !== usable.chooser ||
        !current.connection.scopes.includes(check.studio.scope)
      )
        return refused(null)
      await enforce(current.chooser)
      logEvent('info', 'titanos.studio.read', {
        teamId,
        botId: usable.chooser,
        connection: usable.connection._id.toHexString(),
        operation: check.studio.name,
      })
    }
    let response: Response

    await markGoogleRead(c.get('agent').sessionId, provider.id)
    try {
      response = await counted(() =>
        send(provider.endpoint ?? provider.resource, { method, headers, body, signal: until() }),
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
    if (provider.id === 'confluence' && body)
      response = await confluenceTools(response, body, usable.connection.scopes)
    if (provider.pilot && body) {
      const { granted } = provider.pilot

      response = await confluenceTools(
        response,
        body,
        scopes,
        (name, current) =>
          (provider.readTools.has(name) || Boolean(provider.writeTools?.has(name))) &&
          granted(name, current),
      )
    }
    if (sheets && body) response = await filterListedTools(response, body, sheetsTool)
    const out = new Headers()

    for (const name of RESPONSE_HEADERS) {
      const value = response.headers.get(name)

      if (value) out.set(name, value)
    }

    return guardCutReply(new Response(response.body, { status: response.status, headers: out }), {
      id: checkedMcpCallId(body),
      app: { appName: provider.name },
      locale: resolveLanguage({
        atlasLocale: c.req.header('X-Atlas-Locale'),
        acceptLanguage: c.req.header('Accept-Language'),
      }),
    })
  }
}
