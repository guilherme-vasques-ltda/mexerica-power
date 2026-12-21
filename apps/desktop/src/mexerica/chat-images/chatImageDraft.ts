import { defaultChatImageQuality } from '../../../shared/mexerica/chat-image-advanced'
import { CHAT_IMAGE_PROMPT_LIMIT } from '../../../shared/mexerica/chat-images'

import type {
  ChatImageAdvancedDraft,
  ChatImageAdvancedQuote,
  ChatImageReference,
} from '../../../shared/mexerica/chat-image-advanced'
import type {
  ChatImageAttachment,
  ChatImageDirectDraft,
  ChatImageDirectOption,
  ChatImageDraft,
  ChatImageModel,
  ChatImageProvider,
} from '../../../shared/mexerica/chat-images'
import type { ChatImageOutputDraft } from './ChatImageAdvancedControls'

export type ChatImageFormValue = { providerId: string; model: string; prompt: string }

/** What one request sends: never a price, a payer or an approval. */
export type ChatImageRequest =
  | { kind: 'openai'; draft: ChatImageDraft }
  | { kind: 'advanced'; draft: ChatImageAdvancedDraft; expected: ChatImageAdvancedQuote }
  | { kind: 'direct'; draft: ChatImageDirectDraft; provider: ChatImageDirectOption['provider'] }

function prompt(form: ChatImageFormValue) {
  const text = form.prompt.trim()

  return text && text.length <= CHAT_IMAGE_PROMPT_LIMIT ? text : undefined
}

export function chatImageAdvancedRequest(
  form: ChatImageFormValue,
  providers: ChatImageProvider[],
  references: readonly ChatImageReference[],
  output: ChatImageOutputDraft,
): Extract<ChatImageRequest, { kind: 'advanced' }> | undefined {
  const draft = chatImageDraft(form, providers)
  const operation = references.length ? 'edit' : 'create'
  const caps =
    draft &&
    providers
      .find(({ id }) => id === draft.providerId)
      ?.capabilities?.[draft.model]?.find((capability) => capability.operation === operation)
  const size = caps?.sizes.find(
    ({ aspectRatio, resolution }) =>
      aspectRatio === output.aspectRatio && resolution === output.resolution,
  )
  const preview = output.preview === true

  if (
    !draft ||
    !caps ||
    !size ||
    references.length > caps.maxReferences ||
    (preview && !caps.supportsPartialStream)
  )
    return undefined
  const qualities = caps.qualityByResolution?.[size.resolution] ?? []
  const quality =
    qualities.find((option) => option === output.quality) ?? defaultChatImageQuality(qualities)
  const contentFilter = caps.contentFilter

  return {
    kind: 'advanced',
    draft: {
      ...draft,
      references: references.map(({ id, kind }) => ({ id, kind })),
      output: {
        aspectRatio: size.aspectRatio,
        resolution: size.resolution,
        preview,
        ...(quality && { quality }),
      },
    },
    expected: {
      ...size,
      providerId: draft.providerId,
      model: draft.model,
      operation,
      referenceCount: references.length,
      preview,
      ...(quality && { quality }),
      ...(contentFilter && { contentFilter }),
    },
  }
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
  output?: ChatImageOutputDraft,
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
  const quality =
    offer.qualities?.find((option) => option === output?.quality) ??
    offer.qualities?.find((option) => option === 'low') ??
    offer.qualities?.[0]

  return {
    kind: 'direct',
    provider: offer.provider,
    draft: {
      providerId: offer.providerId,
      model: offer.model,
      prompt: text,
      ...(source && { sourceId: source.id }),
      ...(quality && { quality }),
    },
  }
}
