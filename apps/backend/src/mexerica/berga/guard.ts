// Where the rest of the server keeps BERGA's fixed role: the conversation routes refuse what
// would convert, share, nest, rename, archive or rewrite it, and an agent (a run token, a Bot
// token or an MCP tool) never reaches it at all. The person's own chat keeps working.
import { toolError } from '@/lib/mcp/protocol'

import { settleBergaConnections } from './connections'
import { bergaFullAccess, botLike } from './full-access'
import { bergaProtected, isBerga, isBergaSession } from './marker'

import type { BergaProtectedAction } from './marker'
import type { ToolHandler } from '@/lib/mcp/protocol'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, MiddlewareHandler } from 'hono'

export type AgentCaller = Pick<Context<{ Variables: AuthVariables }>, 'get'>

export { isBerga } from './marker'
// Beside the other check of who is calling, for the chat route.
export { fromSignedInApp, withSessionProof } from '../owner-typed'

/** An agent's run token or a Bot's agent token, rather than a person. */
export function isAgentCaller(c: AgentCaller): boolean {
  return c.get('agentRun') === true || c.get('cliToken')?.kind === 'agent'
}

/** Whether a Bot route opens this conversation: a Bot, or the person's own Berga with full
 * access, which no agent opens. */
export function opensAsBot(c: AgentCaller, conversation: Parameters<typeof botLike>[0]): boolean {
  return botLike(conversation) && !(isBerga(conversation) && isAgentCaller(c))
}

/** What a person may not do to their BERGA chat, by the route below `/conversations/:id`. */
const PERSON_REFUSALS: { method: string; path: RegExp; action: BergaProtectedAction }[] = [
  { method: 'PATCH', path: /^archive$/, action: 'archive' },
  { method: '*', path: /^(avatar|avatar\/image|bot|bot-onboarding)$/, action: 'convert' },
  { method: 'PATCH', path: /^instructions$/, action: 'instructions' },
  { method: 'PATCH', path: /^(visibility|access)$/, action: 'share' },
  { method: '*', path: /^participants(\/.*)?$/, action: 'share' },
  { method: 'POST', path: /^slack-pickup$/, action: 'share' },
  { method: '*', path: /^agents(\/.*)?$/, action: 'share' },
  { method: '*', path: /^parent$/, action: 'reparent' },
  { method: 'PATCH', path: /^title$/, action: 'rename' },
  { method: 'PATCH', path: /^credentials$/, action: 'credentials' },
]

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function personRefusal(method: string, rest: string): BergaProtectedAction | null {
  if (READ_METHODS.has(method)) return null
  const action =
    PERSON_REFUSALS.find(
      (rule) => (rule.method === '*' || rule.method === method) && rule.path.test(rest),
    )?.action ?? null

  // With full access the person chooses Berga's connections as a Bot's (connections.ts).
  return action === 'credentials' && bergaFullAccess() ? null : action
}

function sessionAndRest(path: string): { sessionId: string; rest: string } | null {
  const match = /\/conversations\/([^/]+)(?:\/(.*))?$/.exec(path)

  if (!match?.[1]) return null

  try {
    return { sessionId: decodeURIComponent(match[1]), rest: match[2] ?? '' }
  } catch {
    return null
  }
}

async function chatTarget(c: Context): Promise<string | null> {
  const body = (await c.req.json().catch(() => null)) as { id?: unknown } | null

  return typeof body?.id === 'string' ? body.id : null
}

/**
 * Mounted once on the agent router. A person's protected change is refused; the transcript
 * PUT a client sends after a turn is answered as the server-authoritative skip it already is.
 */
export function bergaRouteGuard(): MiddlewareHandler<{ Variables: AuthVariables }> {
  return protectRoute
}

const protectRoute: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
  const agent = isAgentCaller(c)

  if (agent && c.req.method === 'POST' && c.req.path.endsWith('/chat')) {
    if (await isBergaSession(await chatTarget(c))) throw bergaProtected('agent_access')

    return next()
  }
  const target = sessionAndRest(c.req.path)

  if (!target) return next()
  const refusal = agent ? 'agent_access' : personRefusal(c.req.method, target.rest)
  const transcript = c.req.method === 'PUT' && target.rest === 'transcript'

  if (!refusal && !transcript) {
    // A Berga is settled before its owner's first edit of its connections (connections.ts).
    if (!agent && c.req.method === 'PATCH' && target.rest === 'credentials')
      await settleBergaConnections(target.sessionId)

    return next()
  }
  if (!(await isBergaSession(target.sessionId))) return next()
  if (refusal) throw bergaProtected(refusal)

  return c.json({ ok: true, skipped: 'server_authoritative' })
}

/** MCP tools take a `session_id`; none of them reaches a BERGA chat. */
export function withoutBergaSessions(
  tools: Record<string, ToolHandler>,
): Record<string, ToolHandler> {
  return Object.fromEntries(
    Object.entries(tools).map(([name, handler]) => [
      name,
      async (args: Record<string, unknown>) => {
        const sessionId = typeof args.session_id === 'string' ? args.session_id.trim() : null

        if (await isBergaSession(sessionId))
          return toolError(bergaProtected('agent_access').message)

        return handler(args)
      },
    ]),
  )
}
