import {
  compatibleBaseUrl,
  compatibleHeaders,
  isOfficialOpenAi,
} from '../compatible-provider-bridge.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'
import { cleanVisionImage } from '../vision/image.ts'

import type { ChatImageDraft, ChatImageFailure } from '../../../../shared/mexerica/chat-images.ts'
import type { ReadableStream } from 'node:stream/web'

export const MAX_CHAT_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_REPLY = Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4 + 4096
const SIZE = 1024

async function readJson(response: Response, max: number) {
  if (
    !response.body ||
    !/^application\/json(?:\s*;|$)/iu.test(response.headers.get('content-type') ?? '')
  ) {
    await response.body?.cancel()

    return null
  }
  let size = 0
  const chunks: Uint8Array[] = []
  const reader = (response.body as ReadableStream<Uint8Array>).getReader()

  try {
    for (;;) {
      const { value, done } = await reader.read()

      if (done) break
      size += value.byteLength
      if (size > max) {
        await reader.cancel()

        return null
      }
      chunks.push(value)
    }

    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      data?: unknown
      error?: { code?: unknown; type?: unknown }
    } | null
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

async function refused(response: Response): Promise<ChatImageFailure> {
  const { status } = response
  const error = (await readJson(response, 16_384))?.error
  const codes = new Set([error?.code, error?.type])

  if (codes.has('content_policy_violation') || codes.has('moderation_blocked'))
    return { ok: false, reason: 'refused' }
  if (status === 402 || codes.has('insufficient_quota') || codes.has('billing_hard_limit_reached'))
    return { ok: false, reason: 'quota' }
  if (status === 429) return { ok: false, reason: 'rate_limit' }
  if (status === 401) return { ok: false, reason: 'unavailable' }
  if (status === 403 || status === 404 || codes.has('model_not_found'))
    return { ok: false, reason: 'model_unavailable' }

  return { ok: false, reason: 'failed' }
}

function png(value: unknown) {
  if (typeof value !== 'string' || value.length > MAX_REPLY) return null
  const image = Buffer.from(value, 'base64')

  if (
    image.byteLength < 33 ||
    image.byteLength > MAX_CHAT_IMAGE_BYTES ||
    image.toString('base64') !== value ||
    image.readUInt32BE(16) !== SIZE ||
    image.readUInt32BE(20) !== SIZE
  )
    return null

  return cleanVisionImage(image, 'image/png')
}

type ImageRequest = {
  draft: ChatImageDraft
  source: Buffer | null
  signal: AbortSignal
}

export async function requestChatImage(
  baseUrl: string,
  key: string,
  { draft, source, signal }: ImageRequest,
  send: typeof fetch,
): Promise<{ ok: true; bytes: Buffer } | ChatImageFailure> {
  if (!isOfficialOpenAi(baseUrl) || containsProviderKey(draft.prompt, key))
    return { ok: false, reason: 'invalid' }
  signal.throwIfAborted()
  const response = await send(
    `${compatibleBaseUrl(baseUrl)}/images/${source ? 'edits' : 'generations'}`,
    {
      method: 'POST',
      headers: { ...compatibleHeaders('openai-chat', key), 'content-type': 'application/json' },
      redirect: 'error',
      signal,
      body: JSON.stringify({
        model: draft.model,
        prompt: draft.prompt,
        n: 1,
        size: '1024x1024',
        quality: 'low',
        complexity: 'low',
        output_format: 'png',
        ...(source
          ? { images: [{ image_url: `data:image/png;base64,${source.toString('base64')}` }] }
          : {}),
      }),
    },
  )

  if (!response.ok) return refused(response)
  const data = (await readJson(response, MAX_REPLY))?.data
  const bytes =
    Array.isArray(data) && data.length === 1
      ? png((data[0] as { b64_json?: unknown } | null)?.b64_json)
      : null

  return bytes ? { ok: true, bytes } : { ok: false, reason: 'failed' }
}
