import { t } from '../../i18n/index.ts'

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
export function museNoticeText(): string[] {
  return [
    `${t('When you pick Muse, the audio of your dictation goes to Meta and is handled under its terms.')} ${t('Meta does not promise a date for deleting it.')}`,
    t(
      "Meta's terms list Muse as a standard model, so Meta does not use what you send to train its models. A key that came with a Meta coding subscription is different: it starts in contributor mode, where Meta may use what you send for training until you change that in your Meta account, and Meta allows that key only in its coding tool.",
    ),
  ]
}
