export const CHAT_IMAGE_REFERENCE_LIMIT = 16
export const CHAT_IMAGE_ASPECT_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] as const
export const CHAT_IMAGE_RESOLUTIONS = ['1K', '2K', '4K'] as const

export type ChatImageAspectRatio = (typeof CHAT_IMAGE_ASPECT_RATIOS)[number]
export type ChatImageResolution = (typeof CHAT_IMAGE_RESOLUTIONS)[number]
export type ChatImageQuality = 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'auto'
export type ChatImageContentFilter = 'less-restrictive'
export type ChatImageSize = {
  aspectRatio: ChatImageAspectRatio
  resolution: ChatImageResolution
  width: number
  height: number
}

export type ChatImageCapabilities = {
  operation: 'create' | 'edit'
  maxReferences: number
  sizes: readonly ChatImageSize[]
  supportsPartialStream: boolean
  qualityByResolution?: Partial<Record<ChatImageResolution, readonly ChatImageQuality[]>>
  contentFilter?: ChatImageContentFilter
}

export type ChatImageAdvancedOptions = Pick<ChatImageSize, 'aspectRatio' | 'resolution'> & {
  preview: boolean
  quality?: ChatImageQuality
}

export type ChatImageReference = { kind: 'gallery' | 'file'; id: string }

export type ChatImageFile = { id: string; name: string }

export type ChatImageAdvancedDraft = {
  providerId: string
  model: string
  prompt: string
  references: readonly ChatImageReference[]
  output: ChatImageAdvancedOptions
}

export type ChatImageSelectedOutput = ChatImageSize & {
  preview: boolean
  quality?: ChatImageQuality
  contentFilter?: ChatImageContentFilter
}

export type ChatImageAdvancedQuote = ChatImageSelectedOutput & {
  providerId: string
  model: string
  operation: ChatImageCapabilities['operation']
  referenceCount: number
}

export function defaultChatImageQuality(qualities: readonly ChatImageQuality[]) {
  return qualities.includes('low') ? 'low' : qualities[0]
}

export const CHAT_IMAGE_PROGRESS_CHANNEL = 'mexerica:imageStudioProgress'

export type ChatImageProgressEvent = {
  approvalId: string
  elapsedMs: number
  percent?: number
} & (
  | { stage: 'preparing_references' | 'uploading' | 'generating' | 'saving' }
  | { stage: 'rendering_preview'; partialImageBytes: Uint8Array<ArrayBuffer> }
)
