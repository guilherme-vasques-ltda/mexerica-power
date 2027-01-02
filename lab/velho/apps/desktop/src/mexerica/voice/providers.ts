import { t } from '../../i18n/index.ts'

import type { SpeechToText } from './dictation-offer'
import type {
  VoiceKeyProvider,
  VoiceModelProvider,
} from '../../../shared/mexerica/voice/model-catalog'

/** How each provider is named and where a person gets a key. */
export const VOICE_PROVIDER_INFO: Record<VoiceKeyProvider, { name: string; keysUrl: string }> = {
  openai: { name: 'OpenAI', keysUrl: 'https://platform.openai.com/api-keys' },
  google: { name: 'Google', keysUrl: 'https://aistudio.google.com/apikey' },
  xai: { name: 'Grok (xAI)', keysUrl: 'https://console.x.ai' },
  elevenlabs: { name: 'ElevenLabs', keysUrl: 'https://elevenlabs.io/app/settings/api-keys' },
  meta: { name: 'Muse (Meta)', keysUrl: 'https://dev.meta.ai/help/api-keys/create-api-key' },
  openrouter: { name: 'OpenRouter', keysUrl: 'https://openrouter.ai/keys' },
  vercel: { name: 'Vercel AI Gateway', keysUrl: 'https://vercel.com/ai-gateway' },
  qwen: { name: 'Qwen (Alibaba Cloud)', keysUrl: 'https://home.qwencloud.com/api-keys' },
}

/** A dictation provider's name; Deepgram's key lives with transcription, not with voice. */
export const speechToTextName = (provider: SpeechToText) =>
  provider === 'deepgram' ? 'Deepgram' : VOICE_PROVIDER_INFO[provider].name

export const voiceModelProviderName = (provider: VoiceModelProvider) =>
  provider === 'deepgram' ? 'Deepgram' : VOICE_PROVIDER_INFO[provider].name

export function voiceKeyStatusText(
  status: 'ok' | 'invalid' | undefined,
  last4 = '',
  hideKeySuffix = false,
) {
  if (status === undefined) return t('No key')
  if (hideKeySuffix) return status === 'ok' ? t('Connected') : t('Reconnect needed')
  if (status === 'ok') return t('Key ending in {last4}', { last4 })

  return t('Key ending in {last4} stopped working', { last4 })
}
