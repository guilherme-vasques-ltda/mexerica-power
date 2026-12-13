import { MAX_VISION_BYTES, MAX_VISION_INSTRUCTION } from '../../../../src/mexerica/vision/types.ts'
import { compatibleBaseUrl, compatibleHeaders } from '../compatible-provider-bridge.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'

import type { VisionCard } from './cards.ts'
import type { VisionRequest } from '../../../../src/mexerica/vision/types.ts'

const REQUEST_ID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu
const MAX_RESPONSE_BYTES = 256 * 1024

function imageMatches(bytes: unknown, mime: unknown) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_VISION_BYTES) return false
  const head = Buffer.from(bytes.subarray(0, 12))

  switch (mime) {
    case 'image/png':
      return head.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    case 'image/jpeg':
      return head.subarray(0, 3).toString('hex') === 'ffd8ff'
    case 'image/webp':
      return head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8) === 'WEBP'
    default:
      return false
  }
}

export function validRequest(value: unknown): value is VisionRequest {
  if (!value || typeof value !== 'object') return false
  const { requestId, confirmed, providerId, instruction, model, image, mime } =
    value as Partial<VisionRequest>

  return (
    confirmed === true &&
    typeof requestId === 'string' &&
    REQUEST_ID.test(requestId) &&
    typeof providerId === 'string' &&
    /^[a-f0-9]{64}$/u.test(providerId) &&
    typeof instruction === 'string' &&
    instruction.length <= MAX_VISION_INSTRUCTION &&
    instruction.trim().length > 0 &&
    typeof model === 'string' &&
    model.length > 0 &&
    model.length <= 200 &&
    imageMatches(image, mime)
  )
}

async function readReply(response: Response) {
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()

  if (!response.ok || !response.body || type !== 'application/json') {
    await response.body?.cancel()

    return null
  }
  const chunks: Uint8Array[] = []
  let size = 0

  for await (const value of response.body as AsyncIterable<Uint8Array>) {
    size += value.byteLength
    if (size > MAX_RESPONSE_BYTES) return null
    chunks.push(value)
  }

  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
    choices?: { message?: { content?: unknown } }[]
    content?: { type?: unknown; text?: unknown }[]
    error?: unknown
  } | null
}

export async function requestDescription(
  card: VisionCard,
  input: VisionRequest,
  key: string,
  signal: AbortSignal,
  send: typeof fetch,
) {
  const { model, instruction, image, mime } = input
  const anthropic = card.type === 'anthropic-messages'
  const route = anthropic ? '/messages' : '/chat/completions'
  const data = Buffer.from(image).toString('base64')
  const picture = anthropic
    ? { type: 'image', source: { type: 'base64', media_type: mime, data } }
    : { type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } }
  const content = [picture, { type: 'text', text: instruction.trim() }]
  // Keep the existing limit for compatible endpoints. Never retry a billable image request.
  const limit =
    !anthropic && new URL(card.baseUrl).origin === 'https://api.openai.com'
      ? { max_completion_tokens: 1024 }
      : { max_tokens: 1024 }
  const response = await send(compatibleBaseUrl(card.baseUrl) + route, {
    method: 'POST',
    headers: { ...compatibleHeaders(card.type, key), 'content-type': 'application/json' },
    body: JSON.stringify({ model, ...limit, messages: [{ role: 'user', content }] }),
    redirect: 'error',
    signal,
  })
  const reply = await readReply(response)

  if (!reply || reply.error) return null
  const text = anthropic
    ? reply.content
        ?.filter((part) => part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('')
    : reply.choices?.[0]?.message?.content

  if (typeof text !== 'string' || text.length > 16_384 || containsProviderKey(text, key))
    return null

  return text.trim() || null
}
