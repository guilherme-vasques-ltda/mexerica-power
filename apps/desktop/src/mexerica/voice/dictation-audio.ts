import { locale, t } from '../../i18n/index.ts'

import { retentionText } from './transcription-names'

import type { SpeechToText } from './dictation-offer.ts'

/** Meta's terms, linked from the notice Muse dictation needs. */
export const META_TERMS_URL = 'https://dev.meta.ai/legal/terms-of-service'

/**
 * What an added dictation provider does with the audio, only as its public docs and terms say;
 * null for a provider with nothing confirmed to say here.
 */
export function dictationAudioText(provider: SpeechToText): string | null {
  if (provider === 'deepgram') return retentionText('deepgram')
  if (provider === 'elevenlabs')
    return t('ElevenLabs may keep the audio and the text under its own terms.')
  if (provider === 'meta')
    return t('The audio goes to Meta and is handled under its terms. You accept a notice first.')

  return null
}

/** The notice about Meta, in plain words, shown before the first Muse dictation. */
export function museNoticeText(): string {
  return t(
    'Your audio goes to Meta, which may keep it with no set time limit. If your key came from a Meta coding subscription, Meta may use your data for training.',
  )
}

/** When the notice was last checked against Meta's terms, as a date in the app's language. */
export function museNoticeChecked(): string {
  const date = new Date(2026, 11, 18).toLocaleDateString(locale, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  })

  return t('Checked on {date}', { date })
}
