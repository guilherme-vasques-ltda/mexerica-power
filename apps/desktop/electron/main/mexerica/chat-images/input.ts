import { CHAT_IMAGE_REFERENCE_LIMIT } from '../../../../shared/mexerica/chat-image-advanced.ts'
import {
  CHAT_IMAGE_DIRECT_QUALITIES,
  CHAT_IMAGE_MODELS,
  CHAT_IMAGE_PROMPT_LIMIT,
} from '../../../../shared/mexerica/chat-images.ts'

import {
  matchChatImageOptions,
  openAiAdvancedImageCapabilities,
} from './advanced-image-capabilities.ts'

import type { ChatImageReference } from '../../../../shared/mexerica/chat-image-advanced.ts'
import type {
  ChatImageDirectDraft,
  ChatImageDraft,
  ChatImageScope,
} from '../../../../shared/mexerica/chat-images.ts'

const scopedId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/u.test(value)

export const imageId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value)

export function imageScope(value: unknown): ChatImageScope | null {
  if (!value || typeof value !== 'object') return null
  const { teamId, sessionId } = value as Partial<ChatImageScope>

  return scopedId(teamId) && scopedId(sessionId) ? { teamId, sessionId } : null
}

function selection(value: unknown): ChatImageDirectDraft | null {
  if (!value || typeof value !== 'object') return null
  const { providerId, model, prompt, sourceId } = value as Partial<ChatImageDirectDraft>

  if (
    typeof providerId !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(providerId) ||
    typeof model !== 'string' ||
    !/^[a-zA-Z0-9_.-]{1,160}$/u.test(model) ||
    typeof prompt !== 'string' ||
    prompt.length > CHAT_IMAGE_PROMPT_LIMIT ||
    !prompt.trim() ||
    (sourceId !== undefined && !imageId(sourceId))
  )
    return null

  return { providerId, model, prompt: prompt.trim(), sourceId }
}

export function directImageDraft(value: unknown): ChatImageDirectDraft | null {
  if (!value || typeof value !== 'object' || 'references' in value || 'output' in value) return null
  const draft = selection(value)
  const requested = 'quality' in value ? value.quality : undefined
  const quality = CHAT_IMAGE_DIRECT_QUALITIES.find((option) => option === requested)

  if (!draft || (requested !== undefined && !quality)) return null

  return quality ? { ...draft, quality } : draft
}

export function imageDraft(value: unknown): ChatImageDraft | null {
  const draft = directImageDraft(value)
  const model = CHAT_IMAGE_MODELS.find((candidate) => candidate === draft?.model)

  return draft && model && !draft.quality ? { ...draft, model } : null
}

export function advancedImageDraft(value: unknown) {
  const draft = selection(value)

  if (!draft || !value || typeof value !== 'object' || 'sourceId' in value) return null
  if (!('references' in value) || !Array.isArray(value.references) || !('output' in value))
    return null
  if (value.references.length > CHAT_IMAGE_REFERENCE_LIMIT) return null
  const model = CHAT_IMAGE_MODELS.find((candidate) => candidate === draft.model)

  if (!model) return null
  const references: ChatImageReference[] = []
  const seen = new Set<string>()

  for (const item of value.references) {
    if (
      !item ||
      typeof item !== 'object' ||
      (item.kind !== 'gallery' && item.kind !== 'file') ||
      !imageId(item.id) ||
      'path' in item
    )
      return null
    const key = `${item.kind}:${item.id}`

    if (seen.has(key)) return null
    seen.add(key)
    references.push({ kind: item.kind, id: item.id })
  }
  const operation = references.length ? 'edit' : 'create'
  const capabilities = openAiAdvancedImageCapabilities(model, operation)
  const output =
    capabilities && matchChatImageOptions(capabilities, value.output, references.length)

  return output
    ? { providerId: draft.providerId, model, prompt: draft.prompt, references, output }
    : null
}
