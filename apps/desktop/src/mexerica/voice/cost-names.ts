import { t } from '../../i18n'

import { VOICE_PROVIDER_INFO } from './providers'
import { TRANSCRIPTION_NAMES } from './transcription-names'

import type { CostBlock } from './cost'

/** A block of Settings > Voice by the name the person knows. */
export function costBlockName(block: CostBlock): string {
  switch (block) {
    case 'dictation':
      return t('Dictation (microphone)')
    case 'readAloud':
      return t('Bot voice (read aloud)')
    case 'live':
      return t('Live conversation')
    case 'transcription':
      return t('Audio and video transcription')
    case 'audioTools':
      return t('Audio tools for Bots')
  }
}

/** A provider in a price row by its name; an unknown one as the server sent it. */
export function costProviderName(provider: string): string {
  return (
    (VOICE_PROVIDER_INFO as Record<string, { name: string } | undefined>)[provider]?.name ??
    (TRANSCRIPTION_NAMES as Record<string, string | undefined>)[provider] ??
    provider
  )
}
