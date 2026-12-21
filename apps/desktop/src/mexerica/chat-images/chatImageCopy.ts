import { locale, t } from '../../i18n'

import type { ChatImageQuality } from '../../../shared/mexerica/chat-image-advanced'
import type {
  ChatImageAttachment,
  ChatImageFailure,
  ChatImageModel,
} from '../../../shared/mexerica/chat-images'

export const ORIGIN_NAMES: Record<string, string> = {
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  meta: 'Meta Image 2',
  grok: 'Grok',
}

export const CHAT_IMAGE_LIMIT = 16

export function chatImageQualityLabel(quality: ChatImageQuality) {
  return {
    low: t('Low quality'),
    medium: t('Medium quality'),
    high: t('High quality'),
    xhigh: t('Very high quality'),
    max: t('Maximum quality'),
    auto: t('Automatic'),
  }[quality]
}

const MODEL_LABELS: Record<ChatImageModel, string> = {
  'gpt-image-2.6-flare': 'GPT Image 2.6 Flare',
  'gpt-image-2.6-sunburst': 'GPT Image 2.6 Sunburst',
}

export function chatImageModelLabel(model: string): string {
  return Object.hasOwn(MODEL_LABELS, model) ? MODEL_LABELS[model as ChatImageModel] : model
}

/** Where a saved image came from, when the app recorded it; older images say nothing. */
export function chatImageOrigin({ origin }: ChatImageAttachment): string | undefined {
  const name =
    origin && Object.hasOwn(ORIGIN_NAMES, origin.provider)
      ? ORIGIN_NAMES[origin.provider]
      : undefined

  if (!origin || !name) return undefined
  if (!origin.model) return t('Made with {provider}', { provider: name })

  return t('Made with {provider} · {model}', {
    provider: name,
    model: chatImageModelLabel(origin.model),
  })
}

export function chatImageDate(createdAt: number): string {
  const date = new Date(createdAt)

  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(date)
}

function directFailureText(reason: ChatImageFailure['reason'], provider: string): string | null {
  if (reason === 'refused')
    return t('{provider} refused this request. Change the text and try again.', { provider })
  if (reason === 'rate_limit')
    return t('{provider} is receiving too many requests. Try again in a moment.', { provider })
  if (reason === 'quota') return t('The paying connection has no credit or reached its limit.')
  if (reason === 'timeout')
    return t('{provider} took too long to answer. You may still be charged.', { provider })

  return null
}

/**
 * What a person reads when a request ends without an image; null when nothing needs saying.
 * A direct connection names its own provider instead of OpenAI.
 */
export function chatImageFailureText(
  reason: ChatImageFailure['reason'],
  provider?: string,
): string | null {
  const direct = provider ? directFailureText(reason, provider) : null

  if (direct) return direct
  switch (reason) {
    case 'cancelled':
      return null
    case 'unavailable':
      return t('The connection changed. Choose it again.')
    case 'model_unavailable':
      return t('This model is no longer available. Pick another one.')
    case 'discovery_unknown':
      return t('Could not load models')
    case 'invalid':
      return t('Check the request and try again.')
    case 'busy':
      return t('Another image is being created. Wait for it to finish.')
    case 'expired':
      return t('The confirmation expired. Review the cost again.')
    case 'refused':
      return t('OpenAI refused this request. Change the text and try again.')
    case 'rate_limit':
      return t('OpenAI is receiving too many requests. Try again in a moment.')
    case 'quota':
      return t('Your OpenAI API account has no credit or reached its limit.')
    case 'storage_limit':
      return t('This conversation already has 16 images. Delete one to create another.')
    case 'storage_failed':
      return t('Could not save the image on this computer.')
    case 'saved_pending_access':
      return t('Image saved here. Reopen this conversation when your connection is back.')
    case 'timeout':
      return t('OpenAI took too long to answer. You may still be charged.')
    case 'failed':
      return t('Could not create the image.')
  }
}
