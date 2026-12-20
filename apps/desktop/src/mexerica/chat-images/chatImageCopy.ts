import { locale, t } from '../../i18n'

import type { ChatImageFailure, ChatImageModel } from '../../../shared/mexerica/chat-images'

export const CHAT_IMAGE_LIMIT = 16

const MODEL_LABELS: Record<ChatImageModel, string> = {
  'gpt-image-2.6-flare': 'GPT Image 2.6 Flare',
  'gpt-image-2.6-sunburst': 'GPT Image 2.6 Sunburst',
}

export function chatImageModelLabel(model: ChatImageModel): string {
  return MODEL_LABELS[model]
}

export function chatImageDate(createdAt: number): string {
  const date = new Date(createdAt)

  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(date)
}

/** What a person reads when a request ends without an image; null when nothing needs saying. */
export function chatImageFailureText(reason: ChatImageFailure['reason']): string | null {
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
