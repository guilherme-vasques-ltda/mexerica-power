import {
  compatibleBaseUrl,
  compatibleHeaders,
  isOfficialOpenAi,
} from '../compatible-provider-bridge.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'
import { cleanVisionImage } from '../vision/image.ts'

import { MAX_CHAT_IMAGE_BYTES } from './provider-contract.ts'
import { cleanChatImage, readImageJson } from './provider-response.ts'

import type { ChatImageFailure } from '../../../../shared/mexerica/chat-images.ts'
import type { ChatImageAdapter, ImageProviderRequest } from './provider-contract.ts'

export { MAX_CHAT_IMAGE_BYTES } from './provider-contract.ts'
const MAX_REPLY = Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4 + 4096
const SIZE = 1024

async function refused(response: Response): Promise<ChatImageFailure> {
  const { status } = response
  const error = (
    await readImageJson<{ error?: { code?: unknown; type?: unknown } }>(response, 16_384)
  )?.error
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

export const requestChatImage: ChatImageAdapter<
  ImageProviderRequest & { baseUrl: string }
> = async ({ baseUrl, key, model, prompt, source, signal }, send) => {
  if (!isOfficialOpenAi(baseUrl) || containsProviderKey(prompt, key))
    return { ok: false, reason: 'invalid' }
  const image = source && cleanChatImage(source)

  if (source && !image) return { ok: false, reason: 'invalid' }
  signal.throwIfAborted()
  const response = await send(
    `${compatibleBaseUrl(baseUrl)}/images/${source ? 'edits' : 'generations'}`,
    {
      method: 'POST',
      headers: { ...compatibleHeaders('openai-chat', key), 'content-type': 'application/json' },
      redirect: 'error',
      signal,
      body: JSON.stringify({
        model,
        prompt,
        n: 1,
        size: '1024x1024',
        quality: 'low',
        complexity: 'low',
        output_format: 'png',
        ...(image
          ? {
              images: [
                { image_url: `data:${image.mime};base64,${image.bytes.toString('base64')}` },
              ],
            }
          : {}),
      }),
    },
  )

  if (!response.ok) return refused(response)
  const data = (await readImageJson<{ data?: unknown }>(response, MAX_REPLY))?.data
  const bytes =
    Array.isArray(data) && data.length === 1
      ? png((data[0] as { b64_json?: unknown } | null)?.b64_json)
      : null

  return bytes ? { ok: true, bytes } : { ok: false, reason: 'failed' }
}
