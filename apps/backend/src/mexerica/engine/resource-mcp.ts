import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { canMintCredentials } from '@/lib/byos/credential-role'
import { assembleConversationMcpServers } from '@/lib/mcp/session-servers'
import { mcpServerUrlReason, teamMcpServers } from '@/lib/mcp/team-servers'
import { privateHostReason } from '@/lib/net/safe-outbound'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { decideConnectionAction } from '../connection-policy'
import { mongoConnectionPolicyStore } from '../connection-policy-store'
import { queryServerBoundary } from '../mcp-query-profile'

import { dialMcp, openResourceMcp, record, unavailable } from './resource-mcp-http'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type Request = { id: string; hash: string; args: Record<string, unknown> }
type Definition = {
  id: string
  name: string
  description: string
  hash: string
  parameters: Record<string, unknown>
}
const digest = (...fields: unknown[]) =>
  createHash('sha256').update(JSON.stringify(fields)).digest('hex')

export const connectorDigest = (tools: readonly Definition[]) =>
  digest(tools.map(({ id, hash }) => `${id}:${hash}`).sort((a, b) => a.localeCompare(b)))
const prefix = (ctx: PreviewToolContext, id: string) =>
  digest(ctx.teamId, ctx.sessionId, ctx.userId, id).slice(0, 32)

async function selected(ctx: PreviewToolContext) {
  if (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== ctx.userId) return []
  const source = await credentialSourceOf(ctx.sessionId)

  if (!isLiveBotOf(source, ctx.userId, ctx.teamId) || source.sessionId !== ctx.sessionId) return []
  if (
    !source.credentialAccess?.mcpServerIds?.length ||
    !(await canMintCredentials(ctx.teamId, [ctx.userId]))
  )
    return []
  const live = await getAgentCredentialAccess(ctx, ctx.teamId)
  const permitted = new Set(live.mcpServerIds.map((id) => id.toLowerCase()))
  const ids = source.credentialAccess.mcpServerIds

  return [...new Set(ids.map((id) => id.toLowerCase()))]
    .filter((id) => /^[a-f0-9]{24}$/.test(id) && permitted.has(id))
    .slice(0, 4)
}

async function target(ctx: PreviewToolContext, id: string) {
  const { teamId, sessionId: botId } = ctx
  const server = await teamMcpServers().findOne({ teamId, _id: new ObjectId(id) })

  if (!server || queryServerBoundary(server).kind !== 'legacy' || mcpServerUrlReason(server.url))
    return unavailable()
  const url = new URL(server.url)

  if (url.protocol !== 'https:' || privateHostReason(url) || server.headers.length > 1)
    unavailable()
  const policy = await mongoConnectionPolicyStore.read({ teamId, botId, connection: `mcp:${id}` })

  if (policy && !decideConnectionAction(policy, { effects: null, verified: true }).allowed)
    unavailable()

  return {
    server,
    revision: digest(
      id,
      server.name,
      server.url,
      server.headers,
      server.updatedAt.toISOString(),
      policy?.revision,
    ),
  }
}

async function bounded<T>(
  signal: AbortSignal,
  run: (signal: AbortSignal, revoke: () => void) => Promise<T>,
) {
  const controller = new AbortController()
  const active = AbortSignal.any([controller.signal, signal, AbortSignal.timeout(20_000)])

  active.throwIfAborted()
  const aborted = new Promise<never>((_, reject) => {
    active.addEventListener(
      'abort',
      () => {
        reject(new Error('MCP unavailable'))
      },
      { once: true },
    )
  })

  try {
    return await Promise.race([
      aborted,
      run(active, () => {
        controller.abort()
      }),
    ])
  } finally {
    controller.abort()
  }
}

function monitor(signal: AbortSignal, check: () => Promise<void>, revoke: () => void) {
  const poll = () => {
    void check().then(() => {
      if (!signal.aborted) timer = setTimeout(poll, 250)
    }, revoke)
  }
  let timer = setTimeout(poll, 250)

  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer)
    },
    { once: true },
  )
}

export function createResourceMcp(dial: typeof dialMcp) {
  async function discover(
    ctx: PreviewToolContext,
    id: string,
    signal: AbortSignal,
    guard?: { authorized: () => Promise<boolean>; revoke: () => void },
  ) {
    const { server, revision } = await target(ctx, id)
    const check = async () => {
      signal.throwIfAborted()
      if (!(await selected(ctx)).includes(id) || (await target(ctx, id)).revision !== revision)
        unavailable()
      if (guard && !(await guard.authorized())) unavailable()
      signal.throwIfAborted()
    }

    signal.throwIfAborted()
    if (guard) monitor(signal, check, guard.revoke)
    const { servers } = await assembleConversationMcpServers({
      servers: [server],
      selectedIds: [id],
      checkEgress: check,
    })
    const [endpoint] = servers

    if (!endpoint) return unavailable()
    const remote = await openResourceMcp(endpoint, dial(check), signal)
    const names = new Set<string>()
    const definitions: Definition[] = []

    for (const tool of remote.tools) {
      const { name, description = '', inputSchema: parameters } = tool

      if (names.has(name)) unavailable()
      names.add(name)
      if (
        !/^[a-zA-Z0-9_-]{1,64}$/.test(name) ||
        !record(parameters) ||
        parameters.type !== 'object'
      )
        continue
      const text = [name, description]
      const schema = JSON.stringify(parameters, (key, value: unknown) => {
        if (key) text.push(key)
        if (typeof value === 'string' || typeof value === 'number') text.push(String(value))

        return value
      })

      if (
        Buffer.byteLength(schema) > 8192 ||
        /"(\$ref|\$id|__proto__|constructor|prototype)":/.test(schema) ||
        !remote.safe(text)
      )
        continue
      definitions.push({
        id: prefix(ctx, id) + digest(name).slice(0, 32),
        name,
        description: `[Third-party MCP] ${description.slice(0, 512)}`,
        hash: digest(revision, name, description, parameters),
        parameters,
      })
    }
    await check()

    return { definitions, check, call: remote.call }
  }

  async function resourceMcpList(
    ctx: PreviewToolContext,
    signal: AbortSignal,
  ): Promise<Definition[]> {
    return bounded(signal, async (active) => {
      const ids = await selected(ctx)
      const offers = await Promise.all(
        ids.map(async (id) => {
          try {
            return (await discover(ctx, id, active)).definitions
          } catch {
            return []
          }
        }),
      )

      return offers.flat().slice(0, 32)
    }).catch(() => [])
  }

  async function resourceMcpCall(
    ctx: PreviewToolContext,
    request: Request,
    signal: AbortSignal,
    authorized: () => Promise<boolean>,
  ): Promise<string> {
    return bounded(signal, async (active, revoke) => {
      const { id: requested, hash, args } = request

      if (!/^[a-f0-9]{64}$/.test(requested) || !/^[a-f0-9]{64}$/.test(hash) || !record(args))
        return unavailable()
      const payload = JSON.stringify(args)

      if (Buffer.byteLength(payload) > 32_768 || !(await authorized())) return unavailable()
      const id = (await selected(ctx)).find((candidate) =>
        requested.startsWith(prefix(ctx, candidate)),
      )

      if (!id) return unavailable()
      const remote = await discover(ctx, id, active, { authorized, revoke })
      const definition = remote.definitions.find(
        (item) => item.id === requested && item.hash === hash,
      )

      if (!definition) return unavailable()
      const argumentsCopy: unknown = JSON.parse(payload)

      if (!record(argumentsCopy)) return unavailable()
      const result = await remote.call(definition.name, argumentsCopy)

      await remote.check()

      return result
    }).catch(unavailable)
  }

  return { resourceMcpList, resourceMcpCall }
}

export const { resourceMcpList, resourceMcpCall } = createResourceMcp(dialMcp)
