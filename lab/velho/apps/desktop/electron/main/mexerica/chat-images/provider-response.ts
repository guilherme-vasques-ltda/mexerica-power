import { cleanVisionImage } from '../vision/image.ts'

import { MAX_CHAT_IMAGE_BYTES } from './provider-contract.ts'

import type { ChatImageFailure } from '../../../../shared/mexerica/chat-images.ts'
import type { ReadableStream } from 'node:stream/web'

const maxEncoded = Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4
const maxJson = maxEncoded + 16_384

function imageMime(bytes: Buffer) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  if (bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'

  return null
}

export function cleanChatImage(bytes: Buffer, claimedMime?: unknown, limit = MAX_CHAT_IMAGE_BYTES) {
  if (bytes.length > limit) return null
  const mime = imageMime(bytes)

  if (!mime || (claimedMime !== undefined && mime !== claimedMime)) return null
  const clean = cleanVisionImage(bytes, mime)

  return clean ? { mime, bytes: clean } : null
}

export function inlineDirectImage(data: unknown, claimedMime?: unknown) {
  if (typeof data !== 'string' || !data || data.length > maxEncoded) return null
  const bytes = Buffer.from(data, 'base64')

  return bytes.toString('base64') === data ? cleanChatImage(bytes, claimedMime)?.bytes : null
}

export async function readImageJson<T>(
  response: Response,
  limit = maxJson,
  signal?: AbortSignal,
): Promise<T | null> {
  if (
    !response.body ||
    !/^application\/json(?:\s*;|$)/iu.test(response.headers.get('content-type') ?? '')
  ) {
    await response.body?.cancel()

    return null
  }
  const reader = (response.body as ReadableStream<Uint8Array>).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  const cancel = () => void reader.cancel().catch(() => {})

  signal?.addEventListener('abort', cancel, { once: true })
  try {
    for (;;) {
      signal?.throwIfAborted()
      const part = await reader.read()

      signal?.throwIfAborted()
      if (part.done) return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T
      size += part.value.byteLength
      if (size > limit) {
        await reader.cancel()

        return null
      }
      chunks.push(part.value)
    }
  } catch {
    return null
  } finally {
    signal?.removeEventListener('abort', cancel)
    if (signal?.aborted) cancel()
    reader.releaseLock()
  }
}

export async function directImageFailure(response: Response): Promise<ChatImageFailure> {
  const body = await readImageJson<{ error?: { code?: unknown; status?: unknown } }>(
    response,
    16_384,
  )
  const code = body?.error?.code ?? body?.error?.status

  if (code === 'content_policy_violation' || code === 'moderation_blocked')
    return { ok: false, reason: 'refused' }
  if (response.status === 402 || code === 'insufficient_quota')
    return { ok: false, reason: 'quota' }
  if (response.status === 429) return { ok: false, reason: 'rate_limit' }
  if (response.status === 403 || response.status === 404)
    return { ok: false, reason: 'model_unavailable' }
  if (response.status === 401) return { ok: false, reason: 'unavailable' }

  return { ok: false, reason: 'failed' }
}

export async function indexedImageResult(response: Response) {
  const data = (await readImageJson<{ data?: { b64_json?: unknown }[] }>(response))?.data

  return {
    bytes: Array.isArray(data) && data.length === 1 ? inlineDirectImage(data[0]?.b64_json) : null,
  }
}
