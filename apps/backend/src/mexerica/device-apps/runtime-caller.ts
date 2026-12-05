// Which runtime is calling the bot's tools (MEP-194). The conversation's MCP server accepts the
// runtime's own token and also the person's other tokens (session, CLI); only a token minted for a
// turn the person sent may reach their device apps (see live-turn.ts for which turn). Set ahead of
// the Nuphos /agent-sessions routes and read back by the device_app tool inside the same request.
import { AsyncLocalStorage } from 'node:async_hooks'

import { createMiddleware } from 'hono/factory'

import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'

export type RuntimeCaller = {
  userId: string
  sessionId: string
  teamId: string
  jti: string
  mintedAt: number
}

const callers = new AsyncLocalStorage<RuntimeCaller>()

const TOOLS_PATH = /^\/agent-sessions\/([^/]+)\/teams\/([^/]+)\/mcp-tools$/u

/** The claims of a runtime token minted for a person's own turn, or null. */
export function humanTurnToken(authorization: string | undefined) {
  const bearer = authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined
  const claims = bearer ? verifyPreviewMcpToken(bearer) : null

  if (claims?.hum !== true || claims.act || claims.lim) return null
  if (typeof claims.jti !== 'string' || !claims.jti || typeof claims.iat !== 'number') return null

  return { ...claims, jti: claims.jti }
}

/** The runtime a request comes from: a turn token minted for a person's own message. */
export function runtimeCallerOf(
  path: string,
  authorization: string | undefined,
): RuntimeCaller | null {
  const match = TOOLS_PATH.exec(path)
  const claims = match ? humanTurnToken(authorization) : null

  if (!match || !claims || claims.sid !== match[1] || claims.tid !== match[2]) return null

  return {
    userId: claims.sub,
    sessionId: claims.sid,
    teamId: claims.tid,
    jti: claims.jti,
    mintedAt: claims.iat,
  }
}

export const runtimeCallerScope = createMiddleware(async (c, next) => {
  const caller = runtimeCallerOf(c.req.path, c.req.header('Authorization'))

  if (!caller) return next()
  await callers.run(caller, next)
})

/** The runtime behind the current request, when it is one. */
export function currentRuntimeCaller(): RuntimeCaller | null {
  return callers.getStore() ?? null
}

/**
 * A token minted before the conversation last moved belongs to the runtime it left. Claims count
 * whole seconds, so one from the second of the move is refused too: it may be the old runtime's.
 */
export function mintedSinceMove(mintedAt: number, movedAt: Date | undefined): boolean {
  return !movedAt || mintedAt > Math.floor(movedAt.getTime() / 1000)
}
