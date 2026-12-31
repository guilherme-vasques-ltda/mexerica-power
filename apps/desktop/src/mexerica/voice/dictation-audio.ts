import { locale, t } from '../../i18n/index.ts'

import { retentionText } from './transcription-names'

import type { SpeechToText } from './dictation-offer.ts'

/** Meta's terms, linked from the notice Muse dictation needs. */
export const META_TERMS_URL = 'https://dev.meta.ai/legal/terms-of-service'

/**
 * What an added dictation provider does with the audio, only as its public docs and terms say;
 * null for a provider with nothing confirmed to say here.
 */
export function dictationAudioText(provider: SpeechToText | 'qwen'): string | null {
  if (provider === 'deepgram') return retentionText('deepgram')
  if (provider === 'elevenlabs')
    return t('ElevenLabs may keep the audio and the text under its own terms.')
  if (provider === 'meta')
    return t('The audio goes to Meta and is handled under its terms. You accept a notice first.')

  if (provider === 'qwen')
    return t(
      'The recording goes to Alibaba Cloud in Singapore, which may keep the audio and the text for up to 30 days, or longer if the law or security requires it.',
    )

  return null
}

/** The notice about Meta, in plain words, shown before the first Muse dictation. */
export function museNoticeText(): string {
  return t(
    'Your audio goes to Meta. Under its standard API, Meta does not use your content to train its models, but it may keep it as needed under its terms, with no general deletion deadline.',
  )
}

/** Which key Muse dictation takes, and what accepting here does not replace. */
export function museNoticeKey(): string {
  return t(
    "Use an access key created in Meta's dashboard; a Muse Code subscription does not cover dictation. Accepting is your own decision and does not replace permission from Meta.",
  )
}

/** When the notice was last checked against Meta's terms, as a date in the app's language. */
export function museNoticeChecked(): string {
  const date = new Date(2026, 11, 20).toLocaleDateString(locale, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  })

  return t('Checked on {date}', { date })
}
