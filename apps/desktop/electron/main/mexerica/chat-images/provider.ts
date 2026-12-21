import {
  compatibleBaseUrl,
  compatibleHeaders,
  isOfficialOpenAi,
} from '../compatible-provider-bridge.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'
import { cleanVisionImage } from '../vision/image.ts'

import {
  advancedImagePng,
  MAX_ADVANCED_IMAGE_REPLY,
  readAdvancedImageStream,
} from './advanced-image-response.ts'
import { MAX_CHAT_IMAGE_BYTES } from './provider-contract.ts'
import { cleanChatImage, readImageJson } from './provider-response.ts'

import type { ChatImageSelectedOutput } from '../../../../shared/mexerica/chat-image-advanced.ts'
import type { ChatImageFailure } from '../../../../shared/mexerica/chat-images.ts'
import type { ChatImageAdapter, ImageProgress, ImageProviderRequest } from './provider-contract.ts'

export { MAX_CHAT_IMAGE_BYTES } from './provider-contract.ts'
const MAX_REPLY = Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4 + 4096
const SIZE = 1024

async function refused(response: Response, signal: AbortSignal): Promise<ChatImageFailure> {
  const { status } = response
  const error = (
    await readImageJson<{ error?: { code?: unknown; type?: unknown } }>(response, 16_384, signal)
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
  ImageProviderRequest & {
    baseUrl: string
    advanced?: {
      size: ChatImageSelectedOutput
      references: readonly NonNullable<ReturnType<typeof cleanChatImage>>[]
      allowPreview: () => Promise<boolean>
    }
    progress?: ImageProgress
  }
> = async ({ baseUrl, key, model, prompt, source, signal, advanced, progress }, send) => {
  if (!isOfficialOpenAi(baseUrl) || containsProviderKey(prompt, key))
    return { ok: false, reason: 'invalid' }
  const image = source && cleanChatImage(source)

  if ((source && !image) || (source && advanced)) return { ok: false, reason: 'invalid' }
  const references = advanced?.references ?? (image ? [image] : [])
  const operation = references.length ? 'edit' : 'create'

  signal.throwIfAborted()
  const url = `${compatibleBaseUrl(baseUrl)}/images/${operation === 'edit' ? 'edits' : 'generations'}`
  const body = JSON.stringify({
    model,
    prompt,
    n: 1,
    size: advanced ? `${advanced.size.width}x${advanced.size.height}` : '1024x1024',
    quality: advanced?.size.quality ?? 'low',
    complexity: 'low',
    output_format: 'png',
    ...(advanced?.size.contentFilter === 'less-restrictive' && { moderation: 'low' }),
    ...(advanced?.size.preview && { stream: true, partial_images: 1 }),
    ...(operation === 'edit' && {
      images: references.map(({ mime, bytes }) => ({
        image_url: `data:${mime};base64,${bytes.toString('base64')}`,
      })),
    }),
  })

  progress?.('uploading')
  signal.throwIfAborted()
  const receiving = send(url, {
    method: 'POST',
    headers: { ...compatibleHeaders('openai-chat', key), 'content-type': 'application/json' },
    redirect: 'error',
    signal,
    body,
  })

  progress?.('generating')
  const response = await receiving

  if (signal.aborted) {
    void response.body?.cancel().catch(() => {})
    signal.throwIfAborted()
  }
  if (!response.ok) return refused(response, signal)
  let bytes: Buffer | null

  if (advanced?.size.preview) {
    bytes = await readAdvancedImageStream(
      response,
      operation,
      advanced.size,
      signal,
      async (preview) => {
        if (progress && (await advanced.allowPreview()) && !signal.aborted)
          progress('rendering_preview', preview)
      },
    )
  } else {
    const data = (
      await readImageJson<{ data?: unknown }>(
        response,
        advanced ? MAX_ADVANCED_IMAGE_REPLY : MAX_REPLY,
        signal,
      )
    )?.data
    const raw =
      Array.isArray(data) && data.length === 1
        ? (data[0] as { b64_json?: unknown } | null)?.b64_json
        : null

    bytes = advanced ? advancedImagePng(raw, advanced.size) : png(raw)
  }
  signal.throwIfAborted()

  return bytes ? { ok: true, bytes } : { ok: false, reason: 'failed' }
}
