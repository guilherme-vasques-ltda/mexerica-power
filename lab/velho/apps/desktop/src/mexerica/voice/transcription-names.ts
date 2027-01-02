import { t } from '../../i18n'

import type { TranscriptionProvider } from './transcription'

/** How each transcription provider is named on screen. */
export const TRANSCRIPTION_NAMES: Record<TranscriptionProvider, string> = {
  mamute: 'Mamute',
  deepgram: 'Deepgram',
}

/** Where a person gets a key for each provider. */
export const TRANSCRIPTION_KEY_PAGES: Partial<Record<TranscriptionProvider, string>> = {
  deepgram: 'https://console.deepgram.com/',
}

/** What each provider keeps, as its public terms say. */
export function retentionText(provider: TranscriptionProvider): string {
  return provider === 'deepgram'
    ? t(
        'Deepgram keeps the audio only while it transcribes it, and Mexerica asks it not to use your audio to improve its service.',
      )
    : t(
        'Mamute keeps the audio and the text for 7 days and then deletes them on its own; they cannot be deleted sooner.',
      )
}
