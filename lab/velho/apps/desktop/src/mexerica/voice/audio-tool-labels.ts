import { t } from '../../i18n/index.ts'

/** What the chat shows while a Bot uses an audio tool, in the app's language. */
export function audioToolLabel(tool: string): string | null {
  switch (tool) {
    case 'voice_speech':
      return t('Make speech audio')
    case 'voice_sound_effect':
      return t('Make a sound effect')
    case 'voice_clean_audio':
      return t('Clean up a recording')
    case 'voice_audio_guide':
      return t('Read the audio tools guide')
    default:
      return null
  }
}
