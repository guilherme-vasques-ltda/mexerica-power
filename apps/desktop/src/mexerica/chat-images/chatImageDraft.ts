import { CHAT_IMAGE_PROMPT_LIMIT } from '../../../shared/mexerica/chat-images'

import type {
  ChatImageAttachment,
  ChatImageDirectDraft,
  ChatImageDirectOption,
  ChatImageDraft,
  ChatImageModel,
  ChatImageProvider,
} from '../../../shared/mexerica/chat-images'

export type ChatImageFormValue = { providerId: string; model: string; prompt: string }

/** What one request sends: never a price, a payer or an approval. */
export type ChatImageRequest =
  | { kind: 'openai'; draft: ChatImageDraft }
  | { kind: 'direct'; draft: ChatImageDirectDraft; provider: ChatImageDirectOption['provider'] }

function prompt(form: ChatImageFormValue) {
  const text = form.prompt.trim()

  return text && text.length <= CHAT_IMAGE_PROMPT_LIMIT ? text : undefined
}

/** The request to send, or nothing while a field is missing or no longer offered. */
export function chatImageDraft(
  form: ChatImageFormValue,
  providers: ChatImageProvider[],
  source?: ChatImageAttachment,
): ChatImageDraft | undefined {
  const provider = providers.find((item) => item.id === form.providerId)
  const text = prompt(form)
  const model = form.model as ChatImageModel

  if (!provider || !form.model || !provider.models.includes(model) || !text) return undefined

  return {
    providerId: provider.id,
    model,
    prompt: text,
    ...(source && { sourceId: source.id }),
  }
}

/**
 * The request for the chosen connection. A chosen OpenAI key never becomes a direct offer and a
 * chosen direct offer never falls back to OpenAI: when the choice is gone, nothing is sent.
 */
export function chatImageRequest(
  form: ChatImageFormValue,
  providers: ChatImageProvider[],
  offers: ChatImageDirectOption[],
  source?: ChatImageAttachment,
): ChatImageRequest | undefined {
  if (providers.some((item) => item.id === form.providerId)) {
    const draft = chatImageDraft(form, providers, source)

    return draft && { kind: 'openai', draft }
  }
  const operation = source ? 'edit' : 'create'
  const offer = offers.find(
    (item) =>
      item.providerId === form.providerId &&
      item.model === form.model &&
      item.operation === operation,
  )
  const text = prompt(form)

  if (!offer || !text) return undefined

  return {
    kind: 'direct',
    provider: offer.provider,
    draft: {
      providerId: offer.providerId,
      model: offer.model,
      prompt: text,
      ...(source && { sourceId: source.id }),
    },
  }
}
