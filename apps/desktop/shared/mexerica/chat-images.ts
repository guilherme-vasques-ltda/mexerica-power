export const CHAT_IMAGE_MODELS = ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'] as const
export const CHAT_IMAGE_PROMPT_LIMIT = 4_000
export const CHAT_IMAGE_PRICING = 'https://developers.openai.com/api/docs/pricing#image-generation'

export type ChatImageModel = (typeof CHAT_IMAGE_MODELS)[number]
export type ChatImageScope = { teamId: string; sessionId: string }
export type ChatImageProvider = { id: string; name: string; models: ChatImageModel[] }
export type ChatImageAttachment = { id: string; createdAt: number }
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
export type ChatImageResult = { ok: true; attachment: ChatImageAttachment } | ChatImageFailure

export type ChatImageWindowApi = {
  imageStudioList(scope: ChatImageScope): Promise<ChatImageCatalog | null>
  imageStudioPrepare(scope: ChatImageScope, draft: ChatImageDraft): Promise<ChatImagePrepared>
  imageStudioRun(approvalId: string): Promise<ChatImageResult>
  imageStudioCancel(approvalId: string): Promise<void>
  imageStudioRead(scope: ChatImageScope, id: string): Promise<Uint8Array<ArrayBuffer> | null>
  imageStudioDelete(scope: ChatImageScope, id: string): Promise<boolean>
}
