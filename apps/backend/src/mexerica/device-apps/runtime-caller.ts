// Which runtime is calling the bot's tools (MEP-194). The conversation's MCP server accepts the
// runtime's own token and also the person's other tokens (session, CLI); only the token the app's
// chat minted for a turn the person sent there may reach their device apps, and only one minted
// after the conversation last moved to another runtime, so the runtime it left behind cannot.
// Set ahead of the Nuphos /agent-sessions routes and read back by the device_app tool inside the
// same request.
import { AsyncLocalStorage } from 'node:async_hooks'

import { createMiddleware } from 'hono/factory'

import { agentConversations } from '@/lib/agent/db/shared'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type RuntimeCaller = { userId: string; sessionId: string; teamId: string; mintedAt: number }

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
  if (typeof claims.iat !== 'number') return null

  return { userId: claims.sub, sessionId: claims.sid, teamId: claims.tid, mintedAt: claims.iat }
}

export const runtimeCallerScope = createMiddleware(async (c, next) => {
  const caller = runtimeCallerOf(c.req.path, c.req.header('Authorization'))

  if (!caller) return next()
  await callers.run(caller, next)
})

/** When the conversation last moved to another runtime, if it ever did. */
export async function runtimeMovedAt(sessionId: string): Promise<Date | undefined> {
  const conversation = await agentConversations().findOne(
    { sessionId },
    { projection: { runtimeMigration: 1 } },
  )

  return conversation?.runtimeMigration?.movedAt
}

/**
 * A token minted before the move belongs to the runtime the conversation left. Claims count whole
 * seconds, so one from the second of the move is refused too: it may be the old runtime's.
 */
export function mintedSinceMove(mintedAt: number, movedAt: Date | undefined): boolean {
  return !movedAt || mintedAt > Math.floor(movedAt.getTime() / 1000)
}

/** Whether this tool call comes from the conversation's current runtime, on the person's turn. */
export async function isRuntimeCall(
  ctx: PreviewToolContext,
  movedAt: (sessionId: string) => Promise<Date | undefined> = runtimeMovedAt,
): Promise<boolean> {
  const caller = callers.getStore()

  if (
    caller?.userId !== ctx.userId ||
    caller.sessionId !== ctx.sessionId ||
    caller.teamId !== ctx.teamId
  )
    return false

  return mintedSinceMove(caller.mintedAt, await movedAt(ctx.sessionId))
}
