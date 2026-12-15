import { answerMcp } from '@/lib/mcp/http-answer'
import { calledToolName, fail, handleMcpHttpPayload } from '@/lib/mcp/protocol'

import type { AgentVars } from './shared'
import type { McpSurface, ToolHandler } from '@/lib/mcp/protocol'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export async function serveMcp(
  c: Context<{ Variables: AgentVars & TeamAuthVariables }>,
  load: (payload: unknown) => Promise<{ surface: McpSurface; tools: Record<string, ToolHandler> }>,
) {
  let payload: unknown

  try {
    payload = await c.req.json()
  } catch {
    return c.json(fail(null, -32700, 'Parse error'), 400)
  }
  // Every tool is called on the same path, so the access log needs its name.
  c.set('toolName', calledToolName(payload))
  const { surface, tools } = await load(payload)

  return answerMcp(c, handleMcpHttpPayload(payload, tools, surface))
}

// No server->client SSE stream; JSON-response mode only.
export const sseUnsupported = (c: Context) =>
  c.json(fail(null, -32000, 'SSE stream not supported; use POST.'), 405)
