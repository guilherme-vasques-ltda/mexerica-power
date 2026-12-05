// Which runtime is calling the bot's tools (MEP-194). The conversation's MCP server accepts the
// runtime's own token and also the person's other tokens (session, CLI); only the token the app's
// chat minted for a turn the person sent there may reach their device apps. Set ahead of the Nuphos
// /agent-sessions routes and read back by the device_app tool inside the same request.
import { AsyncLocalStorage } from 'node:async_hooks'

import { createMiddleware } from 'hono/factory'

import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type RuntimeCaller = { userId: string; sessionId: string; teamId: string }

const callers = new AsyncLocalStorage<RuntimeCaller>()

const TOOLS_PATH = /^\/agent-sessions\/([^/]+)\/teams\/([^/]+)\/mcp-tools$/u

/** The runtime a request comes from: a turn token minted for a person's own message in the app. */
export function runtimeCallerOf(
  path: string,
  authorization: string | undefined,
): RuntimeCaller | null {
  const match = TOOLS_PATH.exec(path)
  const bearer = authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined
  const claims = match && bearer ? verifyPreviewMcpToken(bearer) : null

  if (!match || claims?.hum !== true || claims.act || claims.lim) return null
  if (claims.sid !== match[1] || claims.tid !== match[2]) return null

  return { userId: claims.sub, sessionId: claims.sid, teamId: claims.tid }
}

export const runtimeCallerScope = createMiddleware(async (c, next) => {
  const caller = runtimeCallerOf(c.req.path, c.req.header('Authorization'))

  if (!caller) return next()
  await callers.run(caller, next)
})

/** Whether this tool call comes from the runtime of the person's own turn in this conversation. */
export function isRuntimeCall(ctx: PreviewToolContext): boolean {
  const caller = callers.getStore()

  return (
    caller?.userId === ctx.userId &&
    caller.sessionId === ctx.sessionId &&
    caller.teamId === ctx.teamId
  )
}

/** Runs fn as if called by that runtime; for tests. */
export function asRuntimeCall<T>(caller: RuntimeCaller, fn: () => T): T {
  return callers.run(caller, fn)
}
