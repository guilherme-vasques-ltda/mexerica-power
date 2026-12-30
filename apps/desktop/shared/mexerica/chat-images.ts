import type {
  ChatImageAdvancedDraft,
  ChatImageAdvancedQuote,
  ChatImageCapabilities,
  ChatImageFile,
  ChatImageProgressEvent,
  ChatImageReference,
} from './chat-image-advanced.ts'
import type { MetaImageConnectionApi } from './meta-image-access.ts'

export const CHAT_IMAGE_MODELS = ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'] as const
export const CHAT_IMAGE_PROMPT_LIMIT = 4_000
export const CHAT_IMAGE_PRICING = 'https://developers.openai.com/api/docs/pricing#image-generation'

export type ChatImageModel = (typeof CHAT_IMAGE_MODELS)[number]
export type ChatImageScope = { teamId: string; sessionId: string }
export type ChatImageProvider = {
  id: string
  name: string
  models: ChatImageModel[]
  capabilities?: Partial<Record<ChatImageModel, readonly ChatImageCapabilities[]>>
}
export type ChatImageAttachment = { id: string; createdAt: number; origin?: ChatImageOrigin }
export type ChatImageCatalog = {
  providers: ChatImageProvider[]
  attachments: ChatImageAttachment[]
  modelAccess?: 'denied' | 'no_models' | 'check_failed'
}
export type ChatImageDraft = {
  providerId: string
  model: ChatImageModel
  prompt: string
  sourceId?: string
}

export type ChatImageFailure = {
  ok: false
  reason:
    | 'unavailable'
    | 'model_unavailable'
    | 'discovery_unknown'
    | 'invalid'
    | 'busy'
    | 'expired'
    | 'cancelled'
    | 'refused'
    | 'rate_limit'
    | 'quota'
    | 'storage_limit'
    | 'storage_failed'
    | 'saved_pending_access'
    | 'timeout'
    | 'failed'
}
export type ChatImagePrepared = { ok: true; approvalId: string } | ChatImageFailure
export type ChatImageAdvancedPrepared =
  { ok: true; approvalId: string; quote: ChatImageAdvancedQuote } | ChatImageFailure
// The original is returned for the fresh edit only. The gallery does not persist the pairing.
export type ChatImageResult =
  { ok: true; attachment: ChatImageAttachment; comparisonSourceId?: string } | ChatImageFailure

export const CHAT_IMAGE_DIRECT_QUALITIES = ['low', 'medium'] as const
export type ChatImageDirectQuality = (typeof CHAT_IMAGE_DIRECT_QUALITIES)[number]
export type ChatImageDirectDraft = Omit<ChatImageDraft, 'model'> & {
  model: string
  quality?: ChatImageDirectQuality
}
export type ChatImageDirectOption = {
  providerId: string
  provider: 'gemini' | 'meta' | 'grok'
  name: string
  model: string
  operation: 'create' | 'edit'
  qualities?: readonly ChatImageDirectQuality[]
}
export type ChatImageOrigin = Pick<ChatImageDirectOption, 'provider' | 'model' | 'operation'>
export type ChatImageDirectPrepared =
  | {
      ok: true
      approvalId: string
      quote: ChatImageDirectOption & {
        payerLabel: string
        usdMicros: number
        basis?: 'conservative'
        quality?: ChatImageDirectQuality
      }
    }
  | ChatImageFailure

export type ChatImageWindowApi = MetaImageConnectionApi & {
  imageStudioList(scope: ChatImageScope): Promise<ChatImageCatalog | null>
  imageStudioPrepare(scope: ChatImageScope, draft: ChatImageDraft): Promise<ChatImagePrepared>
  imageStudioRun(approvalId: string): Promise<ChatImageResult>
  imageStudioCancel(approvalId: string): Promise<void>
  imageStudioRead(scope: ChatImageScope, id: string): Promise<Uint8Array<ArrayBuffer> | null>
  imageStudioDelete(scope: ChatImageScope, id: string): Promise<boolean>
  imageStudioDirectList?(scope: ChatImageScope): Promise<ChatImageDirectOption[]>
  imageStudioDirectPrepare?(
    scope: ChatImageScope,
    draft: ChatImageDirectDraft,
  ): Promise<ChatImageDirectPrepared>
  imageStudioAdvancedPrepare?(
    scope: ChatImageScope,
    draft: ChatImageAdvancedDraft,
  ): Promise<ChatImageAdvancedPrepared>
  imageStudioChooseFiles?(
    scope: ChatImageScope,
    remaining: number,
  ): Promise<{ ok: true; files: ChatImageFile[] } | ChatImageFailure>
  imageStudioReferencePreview?(
    this: void,
    scope: ChatImageScope,
    reference: ChatImageReference,
  ): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: string } | null>
  imageStudioReleaseFiles?(scope: ChatImageScope, ids: readonly string[]): Promise<void>
  imageStudioAbandon?(scope: ChatImageScope): Promise<void>
  onImageStudioProgress?(this: void, receive: (event: ChatImageProgressEvent) => void): () => void
}
