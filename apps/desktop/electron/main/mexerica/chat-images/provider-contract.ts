import type { ChatImageProgressEvent } from '../../../../shared/mexerica/chat-image-advanced.ts'
import type {
  ChatImageDirectQuality,
  ChatImageFailure,
} from '../../../../shared/mexerica/chat-images.ts'

export const MAX_CHAT_IMAGE_BYTES = 8 * 1024 * 1024
export const MAX_STORED_CHAT_IMAGE_BYTES = 36 * 1024 * 1024

export function interruptedImage(
  deadline: AbortSignal,
  cancellation: AbortSignal,
  current: boolean,
): ChatImageFailure {
  if (deadline.aborted) return { ok: false, reason: 'timeout' }
  if (cancellation.aborted) return { ok: false, reason: 'cancelled' }
  if (!current) return { ok: false, reason: 'unavailable' }

  return { ok: false, reason: 'failed' }
}

export type ImageProgress = (
  stage: 'preparing_references' | 'uploading' | 'generating' | 'saving' | 'rendering_preview',
  bytes?: Buffer,
) => void

export function imageProgress(
  approvalId: string,
  now: () => number,
  active: () => boolean,
  notify?: (event: ChatImageProgressEvent) => void,
): ImageProgress | undefined {
  if (!notify) return
  const started = now()

  return (stage, bytes) => {
    if (!active()) return
    const event = { approvalId, elapsedMs: Math.max(0, now() - started) }

    if (stage !== 'rendering_preview') notify({ ...event, stage })
    else if (bytes) notify({ ...event, stage, partialImageBytes: Uint8Array.from(bytes) })
  }
}

export type ImageProviderRequest = Readonly<{
  key: string
  model: string
  prompt: string
  source: Buffer | null
  signal: AbortSignal
}>

export type ChatImageAdapter<Input extends ImageProviderRequest> = (
  request: Input,
  send: typeof fetch,
) => Promise<{ ok: true; bytes: Buffer } | ChatImageFailure>

export type ImageOperation = 'create' | 'edit'
export type DirectImageProvider = 'gemini' | 'meta' | 'grok'
export type ImagePrice = Readonly<{
  revision: string
  usdMicros: number
  basis?: 'conservative'
}>
export type ImagePayer = Readonly<{ id: string; label: string }>
export type ImageAccess = Readonly<{
  provider: DirectImageProvider
  credential: string
  model: string
  operation: ImageOperation
  quality?: ChatImageDirectQuality
}>

export type DirectImageRequest = ImageProviderRequest &
  Readonly<{
    evidence: Readonly<{
      access: ImageAccess
      payer: ImagePayer
      quote: ImagePrice
      consent: ImagePrice & Readonly<{ payerId: string }>
    }>
  }>

export type ImageWire = {
  request: (
    request: DirectImageRequest,
    source: { mime: string; bytes: Buffer } | null,
  ) => { url: string; headers: Record<string, string>; body: unknown }
  result: (response: Response) => Promise<{ refused?: boolean; bytes?: Buffer | null }>
}
