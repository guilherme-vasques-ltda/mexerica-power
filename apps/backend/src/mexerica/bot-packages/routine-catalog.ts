import { Hono } from 'hono'
import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

export const ROUTINE_CATALOG_TOOL = 'routine_connection'

const connection = z.string().min(1).max(64)
const action = z.string().min(1).max(128)
const input = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('list') }),
  z.strictObject({ operation: z.literal('search'), connection, query: z.string().min(1).max(200) }),
  z.strictObject({ operation: z.literal('detail'), connection, action }),
  z.strictObject({
    operation: z.literal('execute'),
    connection,
    action,
    arguments: z.record(z.string(), z.unknown()).default({}),
  }),
])

const definition = {
  name: ROUTINE_CATALOG_TOOL,
  description:
    'Use a Mexerica Plugins connection already authorized for this routine. List connections, search for an action, read its details, then execute with the chosen connection. The server never selects a connection for you.',
  inputSchema: toolInputJsonSchema(input),
}

function catalogRequest(args: z.infer<typeof input>) {
  if (args.operation === 'list') return { path: '/connections', method: 'GET' }
  if (args.operation === 'detail')
    return {
      path: `/actions/${encodeURIComponent(args.action)}?connection=${encodeURIComponent(args.connection)}`,
      method: 'GET',
    }
  const { operation, ...body } = args

  return { path: `/${operation}`, method: 'POST', body: JSON.stringify(body) }
}

export function routineCatalogHandler(
  authorization: string,
  teamId: string,
  locale: string,
): ToolHandler {
  return async (raw) => {
    const args = input.safeParse(raw)

    if (!args.success) return toolError('Choose a catalog operation and name the connection.')
    const { path, method, body } = catalogRequest(args.data)
    const { teamsRoutes } = await import('@/routes/teams')
    const response = await new Hono()
      .route('/teams', teamsRoutes)
      .request(`/teams/${encodeURIComponent(teamId)}/composio-catalog-actions${path}`, {
        method,
        headers: {
          Authorization: authorization,
          'Content-Type': 'application/json',
          'X-Atlas-Locale': locale,
        },
        body,
      })

    if (!response.ok)
      return toolError('This connection or action is not available to this routine.')

    return toolResult((await response.json()) as Record<string, unknown>)
  }
}

export const routineCatalogTools = (handler: ToolHandler): PreviewToolModule => ({
  definitions: [definition],
  handlers: () => ({ [ROUTINE_CATALOG_TOOL]: handler }),
})
