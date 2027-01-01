import { t } from '../../i18n/index.ts'

import { voiceModelProviderName } from './providers.ts'
import { transcriptionErrorText } from './transcription-text.ts'

import type { VoiceKey } from './contract'
import type { VoiceKeyProvider } from '../../../shared/mexerica/voice/model-catalog'

export type VoiceKeyTestResult = { ok: boolean; text: string }

/** What a finished test says: the key works or the provider refused it. */
export function voiceKeyTested(key: Pick<VoiceKey, 'status'> | null): VoiceKeyTestResult {
  return key?.status === 'ok'
    ? { ok: true, text: t('This key works.') }
    : { ok: false, text: t('The provider did not accept this key.') }
}

/** A test that got no verdict, by the server's error code only: never the provider's own answer. */
export function voiceKeyTestFailed(code: string | undefined): VoiceKeyTestResult {
  const text: Record<string, string> = {
    voice_key_invalid: t('The provider did not accept this key.'),
    voice_key_checks_limited: t('Too many key checks. Try again later.'),
    voice_provider_limited: t(
      'The provider is limiting requests. Wait a few minutes and try again.',
    ),
    research_key_checks_limited: t('Too many key checks. Try again later.'),
    research_unreachable: t('Could not reach the service. Try again.'),
    image_key_checks_limited: t('Too many key checks. Try again later.'),
    image_unreachable: t('Could not reach the service. Try again.'),
    voice_provider_unreachable: t('Could not reach the voice provider. Try again.'),
  }

  return {
    ok: false,
    text:
      (code && (text[code] ?? transcriptionErrorText(code))) ||
      t('Could not test the key. Try again.'),
  }
}

/** Each name read the way its language says it: "do Google", "da OpenAI". */
export function voiceKeyPageLabel(provider: VoiceKeyProvider): string {
  if (provider === 'openai') return t('Get an OpenAI key')
  if (provider === 'google') return t('Get a Google key')
  if (provider === 'elevenlabs') return t('Get an ElevenLabs key')
  if (provider === 'meta') return t('Get a Meta key')
  if (provider === 'openrouter' || provider === 'vercel' || provider === 'qwen')
    return t('Get a key in the {place}', { place: voiceModelProviderName(provider) })

  return t('Get a Grok (xAI) key')
}
