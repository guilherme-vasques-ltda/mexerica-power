import {
  CHAT_IMAGE_MODELS,
  CHAT_IMAGE_PROMPT_LIMIT,
} from '../../../../src/mexerica/chat-images/contract.ts'

import type {
  ChatImageDraft,
  ChatImageScope,
} from '../../../../src/mexerica/chat-images/contract.ts'

const scopedId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/u.test(value)

export const imageId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value)

export function imageScope(value: unknown): ChatImageScope | null {
  if (!value || typeof value !== 'object') return null
  const { teamId, sessionId } = value as Partial<ChatImageScope>

  return scopedId(teamId) && scopedId(sessionId) ? { teamId, sessionId } : null
}

export function imageDraft(value: unknown): ChatImageDraft | null {
  if (!value || typeof value !== 'object') return null
  const { providerId, model, prompt, sourceId } = value as Partial<ChatImageDraft>

  if (
    typeof providerId !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(providerId) ||
    !model ||
    !CHAT_IMAGE_MODELS.includes(model) ||
    typeof prompt !== 'string' ||
    prompt.length > CHAT_IMAGE_PROMPT_LIMIT ||
    !prompt.trim() ||
    (sourceId !== undefined && !imageId(sourceId))
  )
    return null

  return { providerId, model, prompt: prompt.trim(), sourceId }
}
