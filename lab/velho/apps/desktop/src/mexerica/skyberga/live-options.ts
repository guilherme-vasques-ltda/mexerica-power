import {
  LIVE_BYOK_ONLY,
  LIVE_CREDENTIAL_SOURCES,
  LIVE_PROVIDERS,
  LIVE_VOICE_ONLY,
} from '../../../../../packages/skyberga/src/v1.4.ts'

import { LIVE_CREDENTIAL_COPY, LIVE_PROVIDER_COPY } from './live-view.ts'

import type { SkybergaSettingsState } from './bridge.ts'
import type { LiveChoice } from './live-settings.ts'

const PROVIDERS = LIVE_PROVIDERS.map((value) => ({
  value,
  title: LIVE_PROVIDER_COPY[value].name,
  text: LIVE_PROVIDER_COPY[value].text,
}))
const CREDENTIALS = LIVE_CREDENTIAL_SOURCES.filter((value) => value !== 'voice_connection').map(
  (value) => ({
    value,
    title: LIVE_CREDENTIAL_COPY[value].name,
    text: LIVE_CREDENTIAL_COPY[value].text,
  }),
)

/**
 * The providers and credentials offered for this choice, with the saved Voice connection when
 * the server has it.
 */
export function liveOptions(
  connection: SkybergaSettingsState['openaiLiveVoiceConnection'],
  { provider, credentialSource }: Pick<LiveChoice, 'provider' | 'credentialSource'>,
  windows = false,
) {
  const offerVoiceConnection =
    !windows &&
    ((connection !== undefined && connection !== 'server_unsupported') ||
      credentialSource === 'voice_connection')
  const canUseVoiceConnection = connection === 'available'
  const openaiCredentials = provider === 'openai_live' && offerVoiceConnection
  const ownKeyOnly =
    provider === 'openai_live'
      ? !offerVoiceConnection
      : provider !== null && LIVE_BYOK_ONLY.includes(provider)
  const voiceOnly = provider !== null && LIVE_VOICE_ONLY.includes(provider)
  const providers = offerVoiceConnection
    ? PROVIDERS.map((option) =>
        option.value === 'openai_live'
          ? {
              ...option,
              text: 'OpenAI voice that listens while it speaks. Microphone only.' as const,
            }
          : option,
      )
    : PROVIDERS
  const credentials = openaiCredentials
    ? [
        {
          value: 'voice_connection' as const,
          title: LIVE_CREDENTIAL_COPY.voice_connection.name,
          text: LIVE_CREDENTIAL_COPY.voice_connection.text,
          disabled: !canUseVoiceConnection,
        },
        ...CREDENTIALS.filter((option) => option.value === 'byok'),
      ]
    : CREDENTIALS

  return {
    offerVoiceConnection,
    canUseVoiceConnection,
    openaiCredentials,
    ownKeyOnly,
    voiceOnly,
    providers: windows
      ? providers.filter(({ value }) => !LIVE_BYOK_ONLY.includes(value))
      : providers,
    credentials: windows ? credentials.filter(({ value }) => value === 'cloud') : credentials,
  }
}
