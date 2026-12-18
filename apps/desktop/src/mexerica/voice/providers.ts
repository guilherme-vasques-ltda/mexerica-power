import { t } from '../../i18n/index.ts'

import type { VoiceProvider } from './contract'

/** How each provider is named and where a person gets a key. */
export const VOICE_PROVIDER_INFO: Record<VoiceProvider, { name: string; keysUrl: string }> = {
  openai: { name: 'OpenAI', keysUrl: 'https://platform.openai.com/api-keys' },
  google: { name: 'Google', keysUrl: 'https://aistudio.google.com/apikey' },
  xai: { name: 'Grok (xAI)', keysUrl: 'https://console.x.ai' },
  elevenlabs: { name: 'ElevenLabs', keysUrl: 'https://elevenlabs.io/app/settings/api-keys' },
}

export function voiceKeyStatusText(status: 'ok' | 'invalid' | undefined, last4 = '') {
  if (status === undefined) return t('No key')
  if (status === 'ok') return t('Key ending in {last4}', { last4 })

  return t('Key ending in {last4} stopped working', { last4 })
}
