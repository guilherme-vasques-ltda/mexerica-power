// POST /mcp for a restricted turn's runtime only: its bearer is the turn's credential.
import { Hono } from 'hono'

import { answerMcp } from '@/lib/mcp/http-answer'
import { fail, handleMcpHttpPayload } from '@/lib/mcp/protocol'

import type { McpSurface, ToolHandler } from '@/lib/mcp/protocol'

/** The surface and handlers for one call, or null when the credential does not hold. */
export type TurnMcp = { surface: McpSurface; tools: Record<string, ToolHandler> }

export function turnMcpRoutes(lookup: (bearer: string) => Promise<TurnMcp | null>) {
  const app = new Hono()

  app.post('/mcp', async (c) => {
    const bearer = /^Bearer (\S+)$/.exec(c.req.header('authorization') ?? '')?.[1]
    const turn = bearer ? await lookup(bearer) : null

    c.header('Cache-Control', 'no-store')
    if (!turn) return c.json(fail(null, -32001, 'Unauthorized'), 401)
    let payload: unknown

    try {
      payload = await c.req.json()
    } catch {
      return c.json(fail(null, -32700, 'Parse error'), 400)
    }

    return answerMcp(c, handleMcpHttpPayload(payload, turn.tools, turn.surface))
  })

  return app
}
