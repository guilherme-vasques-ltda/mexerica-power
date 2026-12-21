import {
  CHAT_IMAGE_REFERENCE_LIMIT,
  defaultChatImageQuality,
} from '../../../../shared/mexerica/chat-image-advanced.ts'
import { CHAT_IMAGE_MODELS } from '../../../../shared/mexerica/chat-images.ts'

import type {
  ChatImageAspectRatio,
  ChatImageCapabilities,
  ChatImageResolution,
  ChatImageSelectedOutput,
} from '../../../../shared/mexerica/chat-image-advanced.ts'

const openAiSizeTable: readonly (readonly [
  ChatImageAspectRatio,
  ChatImageResolution,
  number,
  number,
])[] = [
  ['1:1', '1K', 1024, 1024],
  ['16:9', '1K', 1280, 720],
  ['9:16', '1K', 720, 1280],
  ['4:3', '1K', 1024, 768],
  ['3:4', '1K', 768, 1024],
  ['3:2', '1K', 1152, 768],
  ['2:3', '1K', 768, 1152],
  ['1:1', '2K', 2048, 2048],
  ['16:9', '2K', 2048, 1152],
  ['9:16', '2K', 1152, 2048],
  ['4:3', '2K', 2048, 1536],
  ['3:4', '2K', 1536, 2048],
  ['3:2', '2K', 1920, 1280],
  ['2:3', '2K', 1280, 1920],
  ['16:9', '4K', 3840, 2160],
  ['9:16', '4K', 2160, 3840],
]

const openAiSizes = openAiSizeTable.map(([aspectRatio, resolution, width, height]) => ({
  aspectRatio,
  resolution,
  width,
  height,
}))
const openAiQuality = ['low', 'medium', 'high', 'xhigh', 'max', 'auto'] as const

export function openAiAdvancedImageCapabilities(
  model: string,
  operation: ChatImageCapabilities['operation'],
): ChatImageCapabilities | undefined {
  if (!CHAT_IMAGE_MODELS.some((available) => available === model)) return undefined

  return {
    operation,
    maxReferences: operation === 'edit' ? CHAT_IMAGE_REFERENCE_LIMIT : 0,
    sizes: openAiSizes,
    supportsPartialStream: true,
    qualityByResolution: { '1K': openAiQuality, '2K': openAiQuality, '4K': openAiQuality },
    contentFilter: 'less-restrictive',
  }
}

export function matchChatImageOptions(
  capabilities: ChatImageCapabilities,
  options: unknown,
  referenceCount: number,
): ChatImageSelectedOutput | undefined {
  if (
    !Number.isInteger(referenceCount) ||
    referenceCount < (capabilities.operation === 'edit' ? 1 : 0) ||
    referenceCount > Math.min(capabilities.maxReferences, CHAT_IMAGE_REFERENCE_LIMIT) ||
    !options ||
    typeof options !== 'object' ||
    !('aspectRatio' in options) ||
    !('resolution' in options)
  )
    return undefined

  const preview = 'preview' in options ? options.preview : false

  if (typeof preview !== 'boolean' || (preview && !capabilities.supportsPartialStream))
    return undefined

  const size = capabilities.sizes.find(
    (candidate) =>
      candidate.aspectRatio === options.aspectRatio && candidate.resolution === options.resolution,
  )

  if (!size) return undefined
  const qualities = capabilities.qualityByResolution?.[size.resolution] ?? []
  const requested = 'quality' in options ? options.quality : undefined
  const quality =
    requested === undefined
      ? defaultChatImageQuality(qualities)
      : qualities.find((candidate) => candidate === requested)

  if (requested !== undefined && quality === undefined) return undefined

  return {
    ...size,
    preview,
    ...(quality && { quality }),
    ...(capabilities.contentFilter && { contentFilter: capabilities.contentFilter }),
  }
}
