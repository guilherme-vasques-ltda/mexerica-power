// The person's Live choices on the settings page, before and after they are whole. The
// contract's `LiveConfig` needs a provider, a credential and at least one medium. Until the
// person has chosen all of that, there is no config to save: nothing is filled in for them.
import {
  isLiveConfig,
  LIVE_BYOK_ONLY,
  LIVE_MAX_FPS,
  LIVE_VOICE_ONLY,
} from '../../../../../packages/skyberga/src/v1.4.ts'

import { LIVE_CREDENTIAL_COPY, LIVE_PROVIDER_COPY, liveMediaWords } from './live-view.ts'

import type { SkybergaSettingsState } from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { Say } from './describe.ts'
import type { LiveConfig, LiveCredentialSource, LiveProvider } from './live-bridge.ts'

/** What was chosen so far. A null is a choice not made yet. */
export type LiveChoice = {
  provider: LiveProvider | null
  credentialSource: LiveCredentialSource | null
  voiceEnabled: boolean
  videoEnabled: boolean
}

export const NO_LIVE_CHOICE: LiveChoice = {
  provider: null,
  credentialSource: null,
  voiceEnabled: false,
  videoEnabled: false,
}

/** The source of the key a provider uses with a key of the person's own. */
export const LIVE_KEY_SOURCE = {
  gemini_live: 'gemini_live',
  openai_realtime: 'openai_realtime',
  gemini_duplex: 'gemini_live',
  openai_live: 'openai_realtime',
} as const

export type LiveKeySource = (typeof LIVE_KEY_SOURCE)[LiveProvider]

/**
 * Google may train on what goes to it through a free-tier key, and nothing says which tier a key
 * is: Live through the person's own Google key always asks first.
 */
export const mayTrainOnKey = (config: LiveConfig) =>
  config.credentialSource === 'byok' && LIVE_KEY_SOURCE[config.provider] === 'gemini_live'

/**
 * What a provider allows, applied to a choice: a provider that runs only with the person's own
 * key gets that key, a voice-only one loses the screen, and full duplex keeps the microphone.
 */
export function fitChoice(choice: LiveChoice, offerVoiceConnection = false): LiveChoice {
  const { provider } = choice

  if (provider === null) return choice
  const ownKeyOnly =
    provider === 'openai_live' ? !offerVoiceConnection : LIVE_BYOK_ONLY.includes(provider)

  return {
    ...choice,
    ...(ownKeyOnly && { credentialSource: 'byok' as const }),
    ...(LIVE_VOICE_ONLY.includes(provider) && { voiceEnabled: true, videoEnabled: false }),
    ...(provider === 'gemini_duplex' && { voiceEnabled: true }),
  }
}

/**
 * The whole config of a choice, or null while something is still missing. The screen goes at
 * the contract's ceiling of one frame per second, and at none when it is off. The time allowed
 * for an interruption is main's to set.
 */
export function liveConfigOf(choice: LiveChoice): LiveConfig | null {
  const { provider, credentialSource, voiceEnabled, videoEnabled } = choice

  if (provider === null || credentialSource === null) return null
  const config = {
    provider,
    credentialSource,
    voiceEnabled,
    videoEnabled,
    maxFps: videoEnabled ? LIVE_MAX_FPS : 0,
  }

  return isLiveConfig(config) ? config : null
}

export const liveChoiceOf = (config: LiveConfig): LiveChoice => ({
  provider: config.provider,
  credentialSource: config.credentialSource,
  voiceEnabled: config.voiceEnabled,
  videoEnabled: config.videoEnabled,
})

/** What is still to be chosen before there is a config, in the order of the page. */
export function liveMissing(choice: LiveChoice): SkyKey[] {
  return [
    ...(choice.provider === null ? (['the provider'] as const) : []),
    ...(choice.credentialSource === null ? (['where the credential comes from'] as const) : []),
    ...(choice.voiceEnabled || choice.videoEnabled ? [] : (['voice or screen'] as const)),
  ]
}

/** Whether the Keychain holds the person's own key for that provider. Absent reads as no. */
export function liveKeySaved(settings: SkybergaSettingsState, provider: LiveProvider): boolean {
  return LIVE_KEY_SOURCE[provider] === 'gemini_live'
    ? settings.geminiLiveKeySaved === true
    : settings.openaiRealtimeKeySaved === true
}

export type LiveStatus = {
  tone: 'success' | 'warning' | 'neutral'
  /** Live can be turned on from the panel: chosen, allowed, and with its key when it needs one. */
  ready: boolean
  line: string
}

/** One line on where Live stands: ready, chosen but not allowed, missing its key, or not set. */
export function liveStatus(
  settings: SkybergaSettingsState,
  choice: LiveChoice,
  say: Say,
): LiveStatus {
  const config = settings.liveConfig ?? null

  if (config === null) {
    const missing = liveMissing(choice).map((part) => say(part))

    return {
      tone: 'neutral',
      ready: false,
      line: say('Missing: {missing}.', { missing: missing.join(', ') }),
    }
  }
  const names = {
    provider: say(LIVE_PROVIDER_COPY[config.provider].name),
    source: say(LIVE_CREDENTIAL_COPY[config.credentialSource].via),
    media: say(liveMediaWords(config)),
  }

  if (config.credentialSource === 'byok' && !liveKeySaved(settings, config.provider))
    return {
      tone: 'warning',
      ready: false,
      line: say(
        'The key is missing. Live does not start without it, and no other credential is used.',
      ),
    }
  if (
    config.credentialSource === 'voice_connection' &&
    settings.openaiLiveVoiceConnection !== 'available'
  )
    return {
      tone: 'warning',
      ready: false,
      line: say('Check the OpenAI connection in Settings › Voice.'),
    }
  if (config.credentialSource === 'voice_connection')
    return settings.liveConsent === true
      ? {
          tone: 'success',
          ready: true,
          line: say('Ready to start with your saved Voice connection.'),
        }
      : {
          tone: 'neutral',
          ready: false,
          line: say('Voice connection selected. Live permission is still off.'),
        }
  if (settings.liveConsent !== true)
    return {
      tone: 'neutral',
      ready: false,
      line: say('Chosen, without permission: {provider} {source}, with {media}.', names),
    }

  return {
    tone: 'success',
    ready: true,
    line: say('Ready: {provider} {source}, with {media}.', names),
  }
}
