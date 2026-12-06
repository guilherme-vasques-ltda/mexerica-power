import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

export const VOICE_PROVIDERS = ['openai', 'google', 'xai'] as const
export type VoiceProvider = (typeof VOICE_PROVIDERS)[number]

/** Call engines: 'speech' listens and speaks on the device; 'realtime' talks to a provider. */
export type VoiceEngine = 'speech' | 'realtime'

/** What this server build can do; each part is still off until its switch is on. */
export const VOICE_IMPLEMENTED: {
  call: readonly VoiceEngine[]
  keys: readonly VoiceProvider[]
  realtime: readonly VoiceProvider[]
  tts: readonly VoiceProvider[]
  stt: readonly VoiceProvider[]
  speechVoices: readonly VoiceProvider[]
} = {
  call: [],
  keys: VOICE_PROVIDERS,
  realtime: [],
  tts: VOICE_PROVIDERS,
  stt: VOICE_PROVIDERS,
  speechVoices: VOICE_PROVIDERS,
}

/**
 * Providers whose live models and voices this build can list and preview, behind the live switch:
 * OpenAI with GPT-Live and Google with Gemini Live. Not in the offer: no app sees live voice until
 * the server can carry a call itself.
 */
export const VOICE_LIVE_PROVIDERS: readonly VoiceProvider[] = ['openai', 'google']

export type VoiceCapabilities = {
  version: 1
  call: VoiceEngine[]
  keys: VoiceProvider[]
  realtime: VoiceProvider[]
  tts: VoiceProvider[]
  stt: VoiceProvider[]
  /** Where the person picks the model and voice that read aloud; absent on servers before it. */
  speechVoices: VoiceProvider[]
  limits: { maxCallSeconds: number; silenceSeconds: number }
}

/**
 * The offer the apps read before showing anything. Absent when the area is off, so an app sees
 * the same answer as from a server that predates voice. Lists only ever grow within version 1.
 */
export function voiceCapabilities(
  settings: MexericaVoiceSettings,
  implemented = VOICE_IMPLEMENTED,
): VoiceCapabilities | undefined {
  if (!settings.enabled) return undefined
  const call = implemented.call.filter((engine) => engine === 'speech' || settings.realtime)
  const withKey = (providers: readonly VoiceProvider[]) =>
    providers.filter((provider) => implemented.keys.includes(provider))

  return {
    version: 1,
    call,
    keys: [...implemented.keys],
    realtime: settings.realtime ? withKey(implemented.realtime) : [],
    tts: settings.tts ? withKey(implemented.tts) : [],
    stt: settings.stt ? withKey(implemented.stt) : [],
    speechVoices: settings.tts
      ? withKey(implemented.speechVoices).filter((provider) => implemented.tts.includes(provider))
      : [],
    limits: { maxCallSeconds: settings.maxCallSeconds, silenceSeconds: settings.silenceSeconds },
  }
}
