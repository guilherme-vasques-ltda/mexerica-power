// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export const MAX_DECLARATION_RESPONSE_BYTES = 512 * 1024
export const RESPONSE_TOO_LARGE = 'the response was larger than 512 KiB'

export type McpHttpResponse = {
  status: number
  contentType: string
  text: string
  sessionId?: string
}

export type ReadMcpResponseOptions = {
  expectedId?: number | string
  notification?: boolean
  signal?: AbortSignal
  onTooLarge?: () => Error
}

function messageIdOf(message: unknown): unknown {
  return message && typeof message === 'object' ? (message as { id?: unknown }).id : undefined
}

function isMatchingRpcMessage(message: unknown, expectedId?: number | string): boolean {
  if (!message || typeof message !== 'object') return false
  if (expectedId !== undefined) return messageIdOf(message) === expectedId

  return 'result' in message || 'error' in message
}

function extractSseEventData(block: string): string | undefined {
  const lines = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())

  if (lines.length === 0) return undefined
  const data = lines.join('\n').trim()

  if (!data || data === '[DONE]') return undefined

  return data
}

function findMatchingEventData(
  block: string,
  expectedId?: number | string,
): { matched: true; data: string } | { matched: false } {
  const data = extractSseEventData(block)

  if (!data) return { matched: false }
  try {
    const parsed = JSON.parse(data) as unknown

    if (isMatchingRpcMessage(parsed, expectedId)) return { matched: true, data }
  } catch {
    // Non-JSON or malformed event; let the caller validate if nothing matches.
  }

  return { matched: false }
}

function formatSseEvent(data: string): string {
  return `${data
    .split('\n')
    .map((line) => `data: ${line}`)
    .join('\n')}\n\n`
}

function consumeSseBlocks(
  buffer: string,
  expectedId?: number | string,
): { matched?: string; rest: string } {
  let pending = buffer
  let boundary: number

  while ((boundary = pending.indexOf('\n\n')) >= 0) {
    const block = pending.slice(0, boundary)

    pending = pending.slice(boundary + 2)
    const found = findMatchingEventData(block, expectedId)

    if (found.matched) return { matched: formatSseEvent(found.data), rest: pending }
  }

  return { rest: pending }
}

async function checkDeclaredSize(
  response: Response,
  limit: number,
  tooLarge: () => Error,
): Promise<void> {
  const contentLength = Number(response.headers.get('content-length') ?? '')

  if (Number.isFinite(contentLength) && contentLength > limit) {
    await response.body?.cancel().catch(() => false)
    throw tooLarge()
  }
}

async function readBoundedText(
  response: Response,
  limit: number,
  tooLarge: () => Error,
  signal?: AbortSignal,
): Promise<string> {
  await checkDeclaredSize(response, limit, tooLarge)
  if (!response.body) {
    const text = await response.text()

    if (Buffer.byteLength(text) > limit) throw tooLarge()

    return text
  }
  const reader = (response.body as ReadableStream<Uint8Array>).getReader()
  const onAbort = () => {
    void reader.cancel().catch(() => false)
  }

  signal?.addEventListener('abort', onAbort, { once: true })
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    for (;;) {
      signal?.throwIfAborted()
      const { done, value } = await reader.read()

      if (done) break
      total += value.byteLength
      if (total > limit) throw tooLarge()
      chunks.push(value)
    }

    return Buffer.concat(chunks).toString('utf8')
  } finally {
    signal?.removeEventListener('abort', onAbort)
    await reader.cancel().catch(() => false)
  }
}

/**
 * Reads an SSE response incrementally and stops as soon as the JSON-RPC
 * message matching `expectedId` arrives, cancelling the open stream so
 * keep-alive Streamable HTTP servers do not hang until timeout.
 */
async function readSseUntilMessage(
  response: Response,
  limit: number,
  tooLarge: () => Error,
  expectedId?: number | string,
  signal?: AbortSignal,
): Promise<string> {
  await checkDeclaredSize(response, limit, tooLarge)
  if (!response.body) {
    const text = await response.text()

    if (Buffer.byteLength(text) > limit) throw tooLarge()

    return text
  }
  const reader = (response.body as ReadableStream<Uint8Array>).getReader()
  const decoder = new TextDecoder()
  const onAbort = () => {
    void reader.cancel().catch(() => false)
  }

  signal?.addEventListener('abort', onAbort, { once: true })
  let total = 0
  let pending = ''
  let collected = ''

  try {
    for (;;) {
      signal?.throwIfAborted()
      const { done, value } = await reader.read()

      if (done) break
      total += value.byteLength
      if (total > limit) throw tooLarge()
      const chunk = decoder.decode(value, { stream: true })

      collected += chunk
      const consumed = consumeSseBlocks((pending + chunk).replaceAll('\r\n', '\n'), expectedId)

      if (consumed.matched) return consumed.matched
      pending = consumed.rest
    }
    const tail = decoder.decode()
    const found = findMatchingEventData((pending + tail).replaceAll('\r\n', '\n'), expectedId)

    return found.matched ? formatSseEvent(found.data) : collected + tail
  } finally {
    signal?.removeEventListener('abort', onAbort)
    await reader.cancel().catch(() => false)
  }
}

function skipNotificationBody(response: Response, isSse: boolean): boolean {
  return response.status === 202 || response.status === 204 || !response.body || isSse
}

export async function readMcpHttpStream(
  response: Response,
  maxBytes = MAX_DECLARATION_RESPONSE_BYTES,
  options: ReadMcpResponseOptions = {},
): Promise<McpHttpResponse> {
  const contentType = response.headers.get('content-type') ?? ''
  const sessionId = response.headers.get('mcp-session-id') ?? undefined
  const tooLarge = options.onTooLarge ?? (() => new Error(RESPONSE_TOO_LARGE))
  const isSse = contentType.toLowerCase().includes('text/event-stream')

  if (
    response.status < 200 ||
    response.status >= 300 ||
    (options.notification && skipNotificationBody(response, isSse))
  ) {
    await response.body?.cancel().catch(() => false)

    return { status: response.status, contentType, text: '', sessionId }
  }

  const text = isSse
    ? await readSseUntilMessage(response, maxBytes, tooLarge, options.expectedId, options.signal)
    : await readBoundedText(response, maxBytes, tooLarge, options.signal)

  return { status: response.status, contentType, text, sessionId }
}

function parseSsePayloads(body: string): unknown[] {
  const blocks = body.replaceAll('\r\n', '\n').split('\n\n')
  const payloads: string[] = []

  for (const block of blocks) {
    const dataLines = block
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter((line) => line.length > 0 && line !== '[DONE]')

    if (dataLines.length === 0) continue
    const joined = dataLines.join('\n')

    try {
      JSON.parse(joined)
      payloads.push(joined)
    } catch {
      payloads.push(...dataLines)
    }
  }

  return payloads.map((payload) => JSON.parse(payload) as unknown)
}

/** One JSON-RPC message from a streamable-HTTP or SSE response body. */
export function mcpMessageFromHttp(
  contentType: string,
  text: string,
  expectedId?: number | string,
): unknown {
  const body = text.trim()

  if (!body) return undefined
  if (contentType.toLowerCase().includes('text/event-stream')) {
    const messages = parseSsePayloads(body)

    if (expectedId !== undefined) {
      return messages.find((message) => messageIdOf(message) === expectedId)
    }

    return (
      messages.findLast(
        (message) =>
          Boolean(message && typeof message === 'object') &&
          ('result' in (message as object) || 'error' in (message as object)),
      ) ?? messages.at(-1)
    )
  }

  return JSON.parse(body) as unknown
}

export function requestMetadata(body: unknown): {
  expectedId?: number | string
  notification: boolean
} {
  if (!body || typeof body !== 'object') return { notification: true }
  const id = (body as { id?: unknown }).id

  return typeof id === 'number' || typeof id === 'string'
    ? { expectedId: id, notification: false }
    : { notification: true }
}
