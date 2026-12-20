export const CHAT_IMAGE_REFERENCE_LIMIT = 16
export const CHAT_IMAGE_ASPECT_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] as const
export const CHAT_IMAGE_RESOLUTIONS = ['1K', '2K', '4K'] as const

export type ChatImageAspectRatio = (typeof CHAT_IMAGE_ASPECT_RATIOS)[number]
export type ChatImageResolution = (typeof CHAT_IMAGE_RESOLUTIONS)[number]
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
}

export type ChatImageAdvancedOptions = Pick<ChatImageSize, 'aspectRatio' | 'resolution'> & {
  preview: boolean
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

export type ChatImageAdvancedQuote = ChatImageSize & {
  providerId: string
  model: string
  operation: ChatImageCapabilities['operation']
  referenceCount: number
  preview: boolean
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
