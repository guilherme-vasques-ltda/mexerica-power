// The Otto MCP server (otto.doti.gg), reached with the person's own key: one fixed endpoint,
// the key only in the Authorization header, and every answer read as data.
import { AppError } from '@/lib/errors'

export const OTTO_ENDPOINT = 'https://mcp.otto.doti.gg/mcp'

const PROTOCOL = '2025-06-18'
const TIMEOUT_MS = 60_000
const MAX_BODY = 2_000_000

export type OttoFetch = (input: string, init: RequestInit) => Promise<Response>

export type OttoDeps = { fetch?: OttoFetch }

/** The person's message when Otto refuses; Otto's own text in `detail`, never shown raw. */
export class OttoError extends AppError {
  constructor(
    code: string,
    message: string,
    readonly detail?: string,
  ) {
    super(code === 'otto_key_invalid' ? 401 : 502, code, message)
  }
}

const transport = (status: number) => {
  if (status === 401) return new OttoError('otto_key_invalid', 'The Otto key was refused')
  if (status === 403) return new OttoError('otto_forbidden', 'This Otto account has no access')
  if (status === 429) return new OttoError('otto_rate_limited', 'Otto asked to wait a little')

  return new OttoError('otto_unavailable', 'Otto did not answer')
}

type RpcReply = {
  result?: {
    content?: { type: string; text?: string }[]
    structuredContent?: unknown
    isError?: boolean
  }
  error?: { message?: string }
}

async function readReply(response: Response): Promise<RpcReply | null> {
  const text = await response.text()

  if (text.length > MAX_BODY) throw new OttoError('otto_unavailable', 'Otto sent too much data')
  if (!text) return null
  if ((response.headers.get('content-type') ?? '').includes('text/event-stream')) {
    const data = text
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .reverse()
      .find((line) => line.startsWith('{'))

    return data ? (JSON.parse(data) as RpcReply) : null
  }

  return JSON.parse(text) as RpcReply
}

function payloadOf(reply: RpcReply | null): unknown {
  const result = reply?.result

  if (!result) {
    throw new OttoError('otto_unavailable', 'Otto did not answer', reply?.error?.message)
  }
  const text = (result.content ?? [])
    .map((part) => (part.type === 'text' ? (part.text ?? '') : ''))
    .join('\n')
    .trim()

  if (result.isError) throw new OttoError('otto_refused', 'Otto refused the request', text)
  if (result.structuredContent !== undefined) return result.structuredContent
  const fenced = /^```(?:json)?\n([\s\S]*)\n```$/u.exec(text)?.[1] ?? text

  try {
    return JSON.parse(fenced)
  } catch {
    return { message: text }
  }
}

/** One Otto session: initialize, then the tool call, with the session id Otto hands out. */
export async function callOtto(
  key: string,
  tool: string,
  args: Record<string, unknown>,
  deps: OttoDeps = {},
): Promise<unknown> {
  const fetchImpl = deps.fetch ?? fetch
  let session: string | null = null
  const post = async (body: Record<string, unknown>) => {
    let response: Response

    try {
      response = await fetchImpl(OTTO_ENDPOINT, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': PROTOCOL,
          ...(session ? { 'mcp-session-id': session } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', ...body }),
      })
    } catch {
      throw new OttoError('otto_unavailable', 'Otto did not answer')
    }
    if (!response.ok) throw transport(response.status)
    session = response.headers.get('mcp-session-id') ?? session

    return response
  }

  await readReply(
    await post({
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: PROTOCOL,
        capabilities: {},
        clientInfo: { name: 'Mexerica', version: '1' },
      },
    }),
  )
  await post({ method: 'notifications/initialized' })

  try {
    return payloadOf(
      await readReply(
        await post({ id: 2, method: 'tools/call', params: { name: tool, arguments: args } }),
      ),
    )
  } catch (error) {
    if (error instanceof SyntaxError) throw new OttoError('otto_unavailable', 'Otto did not answer')
    throw error
  }
}
