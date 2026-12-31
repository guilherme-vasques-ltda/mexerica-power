// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

const CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EAI_AGAIN',
])

export type McpListErrorCode = 'response_too_large' | 'unsupported_protocol' | 'invalid_protocol'

export class McpListError extends Error {
  constructor(
    message: string,
    readonly code: McpListErrorCode = 'invalid_protocol',
    readonly httpStatus?: number,
  ) {
    super(message)
  }
}

export function statusReason(status: number): string {
  if (status === 405) {
    return (
      'the server answered HTTP 405 to POST, as a legacy HTTP+SSE endpoint does. Only ' +
      'Streamable HTTP is supported: use its Streamable HTTP endpoint (often /mcp) instead'
    )
  }
  if (status >= 300 && status < 400) {
    return `the server redirected (HTTP ${String(status)}), which is not followed`
  }

  return `the server answered HTTP ${String(status)}`
}

export function mcpListFailure(err: unknown): string {
  if (err instanceof McpListError) return err.message
  const { name, cause, code } = (err ?? {}) as {
    name?: unknown
    cause?: { name?: unknown }
    code?: unknown
  }

  if (name === 'TimeoutError' || cause?.name === 'TimeoutError') {
    return 'the server did not answer within 8 seconds'
  }

  return typeof code === 'string' && CONNECTION_CODES.has(code)
    ? `the connection failed (${code})`
    : 'the connection failed'
}
