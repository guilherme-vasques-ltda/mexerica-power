import { mcpMessageFromHttp, readMcpHttpStream } from '@/lib/mcp/http-response'
import { AppError } from '@/lib/errors'

import { readUniqueMcpMessages } from '../connection-policy-mcp'

const MAX_LIST_BYTES = 8 * 1024 * 1024

export async function filterListedTools(
  response: Response,
  body: Uint8Array,
  allowed: (name: string) => boolean,
) {
  const parsed = readUniqueMcpMessages(body)
  const request = parsed?.messages[0] as { id: string | number; method?: unknown } | undefined

  if (parsed?.batch || request?.method !== 'tools/list' || !response.ok) return response
  const reply = await readMcpHttpStream(response, MAX_LIST_BYTES, {
    expectedId: request.id,
    onTooLarge: () => new AppError(502, 'mcp_upstream_error', 'Remote MCP server request failed.'),
  })
  const message = mcpMessageFromHttp(reply.contentType, reply.text, request.id) as {
    result?: { tools?: { name: string }[] }
  } | null
  const tools = message?.result?.tools
  const headers = new Headers()
  const session = response.headers.get('mcp-session-id')

  if (session) headers.set('mcp-session-id', session)
  if (!Array.isArray(tools)) return Response.json(message, { headers })

  return Response.json(
    {
      ...message,
      result: { ...message?.result, tools: tools.filter(({ name }) => allowed(name)) },
    },
    { headers },
  )
}
