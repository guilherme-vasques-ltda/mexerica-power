import { AppError } from '@/lib/errors'

import { VOICE_LIVE_PROVIDERS, VOICE_PROVIDERS } from './capabilities'
import { realtimeModelText, realtimeVoiceText } from './live-catalog'
import { defaultSpeechChoice, sentSpeechChoice } from './speech-voices'

import type { VoiceCapabilities, VoiceProvider } from './capabilities'
import type { VoiceKeyStatus } from './keys'

/** What reads a Bot's replies aloud: this computer's voice, by name, or a provider's model and voice. */
export type BotReadAloud =
  | { provider: 'device'; voice?: string }
  | { provider: VoiceProvider; model: string | null; voice: string }

/** Whether people may call the Bot, and with which provider, model and voice. */
export type BotLive = { enabled: boolean; provider?: VoiceProvider; model?: string; voice?: string }

/**
 * How one Bot speaks. 'default' follows the account's choices; 'custom' carries its own. A Bot
 * that does not speak stays in text, whatever else is saved.
 */
export type BotVoice =
  | { mode: 'default'; speaks: boolean }
  | { mode: 'custom'; speaks: boolean; readAloud: BotReadAloud; live: BotLive }

/** What a Bot can do with voice: 'Has live conversation', 'Only reads aloud', 'No voice'. */
export type BotVoiceBadge = 'live' | 'read-aloud' | 'none'

export const DEFAULT_BOT_VOICE: BotVoice = { mode: 'default', speaks: true }

/** A device voice is named by the system that installed it; there is no list to check it against. */
const DEVICE_VOICE_MAX = 200
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/u

const refuse = (message: string): never => {
  throw new AppError(422, 'bot_voice_invalid', message)
}

const isProvider = (value: unknown): value is VoiceProvider =>
  VOICE_PROVIDERS.includes(value as VoiceProvider)

function sentReadAloud(sent: unknown, voice: VoiceCapabilities): BotReadAloud {
  const { provider, model, voice: name } = (sent ?? {}) as Record<string, unknown>

  if (provider === 'device') {
    if (model != null) refuse("This computer's voice has no model")
    if (name == null || name === '') return { provider }
    if (typeof name !== 'string' || name.length > DEVICE_VOICE_MAX || CONTROL.test(name))
      refuse('This voice name is not valid')

    return { provider, voice: name as string }
  }
  if (!isProvider(provider) || !voice.tts.includes(provider))
    refuse('This service does not read aloud on this server')

  const chosen = provider as VoiceProvider

  return {
    provider: chosen,
    ...sentSpeechChoice(chosen, { model, voice: name || defaultSpeechChoice(chosen).voice }),
  }
}

function sentLive(sent: unknown, callable: readonly VoiceProvider[]): BotLive {
  const { enabled, provider, model, voice } = (sent ?? {}) as Record<string, unknown>

  if (typeof enabled !== 'boolean') refuse('Say whether live conversation is on')
  if (!enabled) return { enabled: false }
  if (!isProvider(provider) || !callable.includes(provider))
    refuse('This service has no live conversation')
  const live = provider as VoiceProvider
  const picked = realtimeModelText(live, model)

  return {
    enabled: true,
    provider: live,
    ...(picked ? { model: picked } : {}),
    voice: realtimeVoiceText(live, voice),
  }
}

function botVoiceOf(
  sent: unknown,
  voice: VoiceCapabilities,
  callable: readonly VoiceProvider[],
): BotVoice {
  const { mode, speaks, readAloud, live } = (sent ?? {}) as Record<string, unknown>

  if (typeof speaks !== 'boolean') refuse('Say whether the Bot speaks')
  if (mode === 'default') return { mode, speaks: speaks as boolean }
  if (mode !== 'custom') refuse('Unknown voice mode')

  return {
    mode: 'custom',
    speaks: speaks as boolean,
    readAloud: sentReadAloud(readAloud, voice),
    live: sentLive(live, callable),
  }
}

/**
 * A choice sent by an app, refused unless every part is one this server knows. A live conversation
 * names one of the providers this server offers for calls now.
 */
export function sentBotVoice(sent: unknown, voice: VoiceCapabilities): BotVoice {
  return botVoiceOf(sent, voice, voice.relay?.providers ?? [])
}

/**
 * The badge, from the Bot's choice and what the server carries. Live only when the Bot speaks, its
 * live conversation is on, the server carries calls with that provider and whoever pays for the
 * Bot, its maker, has a working key for it. The account default is kept on each computer, so a
 * Bot that follows it counts as live with any provider the maker could call.
 */
export function botVoiceBadge(
  choice: BotVoice,
  voice: VoiceCapabilities | undefined,
  payerKeys: { provider: string; status: VoiceKeyStatus }[],
): BotVoiceBadge {
  if (!choice.speaks) return 'none'
  const carried = voice?.relay?.providers ?? []
  const wanted =
    choice.mode === 'default'
      ? carried
      : choice.live.enabled && choice.live.provider
        ? [choice.live.provider]
        : []
  const callable = wanted.some(
    (provider) =>
      carried.includes(provider) &&
      payerKeys.some((key) => key.provider === provider && key.status === 'ok'),
  )

  return callable ? 'live' : 'read-aloud'
}

/**
 * A saved choice as this build reads it: anything it no longer knows falls back to the default. A
 * live provider the server no longer offers for calls is kept, and the badge reads it as reading aloud.
 */
export function savedBotVoice(saved: unknown, voice: VoiceCapabilities): BotVoice {
  try {
    return saved ? botVoiceOf(saved, voice, VOICE_LIVE_PROVIDERS) : DEFAULT_BOT_VOICE
  } catch {
    const speaks = (saved as { speaks?: unknown }).speaks

    return { mode: 'default', speaks: typeof speaks === 'boolean' ? speaks : true }
  }
}
