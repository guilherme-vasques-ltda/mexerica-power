import type { ChatImageFailure } from '../../../../shared/mexerica/chat-images.ts'

export const MAX_CHAT_IMAGE_BYTES = 8 * 1024 * 1024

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
    request: ImageProviderRequest,
    source: { mime: string; bytes: Buffer } | null,
  ) => { url: string; headers: Record<string, string>; body: unknown }
  result: (response: Response) => Promise<{ refused?: boolean; bytes?: Buffer | null }>
}
