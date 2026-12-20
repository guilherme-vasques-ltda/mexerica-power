import { CHAT_IMAGE_PROMPT_LIMIT } from '../../../shared/mexerica/chat-images'

import type {
  ChatImageAttachment,
  ChatImageDraft,
  ChatImageModel,
  ChatImageProvider,
} from '../../../shared/mexerica/chat-images'

export type ChatImageFormValue = { providerId: string; model: ChatImageModel | ''; prompt: string }

/** The request to send, or nothing while a field is missing or no longer offered. */
export function chatImageDraft(
  form: ChatImageFormValue,
  providers: ChatImageProvider[],
  source?: ChatImageAttachment,
): ChatImageDraft | undefined {
  const provider = providers.find((item) => item.id === form.providerId)
  const prompt = form.prompt.trim()

  if (!provider || !form.model || !provider.models.includes(form.model)) return undefined
  if (!prompt || prompt.length > CHAT_IMAGE_PROMPT_LIMIT) return undefined

  return {
    providerId: provider.id,
    model: form.model,
    prompt,
    ...(source && { sourceId: source.id }),
  }
}
