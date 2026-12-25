// Counts a connector call where it really leaves, after every approval and permission check. Off,
// each wrapper only runs what it was given.
import { config } from '@/config'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'

import { readUniqueMcpMessages } from '../connection-policy-mcp'
import { deferAudit } from '../mcp-call-audit/measure'

import { CUSTOM_CONNECTOR, nativeToolConnector } from './classify'
import { recordConnectorUse } from './store'

import type { ConnectorUse } from './store'
import type { AgentRef } from '@/lib/agents/identity'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'
import type { AgentVars } from '@/routes/agent-sessions/shared'
import type { MiddlewareHandler } from 'hono'

export type CountDeps = {
  enabled?: () => boolean
  record?: (use: ConnectorUse) => Promise<unknown>
}

type Use = Omit<ConnectorUse, 'ok' | 'calls'> & { calls?: number }

const isOn = (deps: CountDeps) => (deps.enabled ?? (() => config.mexericaConnectorUsage.enabled))()

function save(use: Use, ok: boolean, deps: CountDeps) {
  const record = deps.record ?? ((entry: ConnectorUse) => recordConnectorUse(entry))

  deferAudit(() => record({ ...use, calls: use.calls ?? 1, ok }))
}

/** Runs one call and counts it: a success when it ended and `succeeded` agrees, a failure otherwise. */
export async function countConnectorCall<T>(
  use: Use,
  run: () => Promise<T>,
  succeeded: (result: T) => boolean = () => true,
  deps: CountDeps = {},
): Promise<T> {
  if (use.calls === 0 || !use.userId || !isOn(deps)) return run()
  let result: T

  try {
    result = await run()
  } catch (error) {
    save(use, false, deps)
    throw error
  }
  save(use, succeeded(result), deps)

  return result
}

export const ownerOf = (agent: Pick<AgentRef, 'userId' | 'conversationOwnerUserId'>) =>
  agent.conversationOwnerUserId ?? agent.userId

/** The account whose conversation a bearer speaks for; empty when it is not a conversation's. */
export const bearerOwner = (authorization: string) =>
  verifyPreviewMcpToken(authorization.replace(/^Bearer /u, ''))?.own ?? ''

function toolCalls(body: Uint8Array | undefined) {
  const messages = (body && readUniqueMcpMessages(body)?.messages) ?? []

  return messages.filter(
    (message) => (message as { method?: unknown } | null)?.method === 'tools/call',
  ).length
}

/** A request to a server a team registered: counted without its name or address. */
export function countTeamMcp(
  agent: AgentRef,
  body: Uint8Array | undefined,
  run: () => Promise<Response>,
  deps: CountDeps = {},
) {
  if (!isOn(deps)) return run()

  return countConnectorCall(
    {
      userId: ownerOf(agent),
      origin: 'mcp',
      connector: CUSTOM_CONNECTOR,
      calls: toolCalls(body),
    },
    run,
    (response) => response.ok,
    deps,
  )
}

/** Our tools say a call did not work with `isError`, or with `ok: false` in the answer. */
function toolSucceeded(result: Awaited<ReturnType<ToolHandler>>) {
  const answer = result.structuredContent as { ok?: unknown } | null | undefined

  return result.isError !== true && answer?.ok !== false
}

/** Wraps the tools that reach a connector; every other one is left as it is. */
export function countNativeTools(
  modules: PreviewToolModule[],
  deps: CountDeps = {},
): PreviewToolModule[] {
  if (!isOn(deps)) return modules
  const wrap = (
    [name, handler]: [string, ToolHandler],
    ctx: PreviewToolContext,
  ): [string, ToolHandler] => {
    const connector = nativeToolConnector(name)

    if (!connector) return [name, handler]
    const use = { userId: ownerOf(ctx), origin: 'native' as const, connector }

    return [name, (args) => countConnectorCall(use, () => handler(args), toolSucceeded, deps)]
  }

  return modules.map((module) => ({
    ...module,
    handlers: (ctx) =>
      Object.fromEntries(Object.entries(module.handlers(ctx)).map((entry) => wrap(entry, ctx))),
  }))
}

const PLUGIN_EXECUTE = /\/(trello|figma|canva|supabase|vercel)-integrations\/[^/]+\/execute$/u

/**
 * The team connectors that have a card of their own but run through Mexerica Plugins. A request
 * refused before it left (4xx) is not a use.
 */
export function countPluginExecute(
  deps: CountDeps = {},
): MiddlewareHandler<{ Variables: AgentVars }> {
  return async (c, next) => {
    await next()
    const connector = PLUGIN_EXECUTE.exec(c.req.path)?.[1]
    const { status } = c.res

    if (!connector || !isOn(deps) || (status >= 300 && status < 500)) return
    save({ userId: ownerOf(c.get('agent')), origin: 'plugins', connector }, status < 300, deps)
  }
}
