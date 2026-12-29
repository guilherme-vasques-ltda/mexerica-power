import {
  DEFAULT_DICTATION_PROVIDERS,
  DEFAULT_READ_ALOUD_PROVIDERS,
  DEFAULT_REALTIME_PROVIDERS,
} from '@/config/mexerica-voice'

import { AUDIO_TOOLS } from './audio-tools/limits'
import { DICTATION_PROVIDERS, MUSE_TERMS_VERSION } from './dictation'

import {
  GEMINI_BOT_VERSION,
  GEMINI_TERMS_VERSION,
  RELAY_AUDIO,
  RELAY_PROTOCOL,
  SILENCE_CHOICES,
} from './relay/protocol'

import type { AudioTool } from './audio-tools/limits'
import type { DictationProvider } from './dictation'
import type { VoiceModelCatalog } from './model-catalog'
import type { ReserveOffer } from './voice-reserve'
import type { offeredTuning } from './voice-tuning'

import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

/** Meta's key only dictates with Muse here, while dictation offers it. */
export const VOICE_PROVIDERS = ['openai', 'google', 'xai', 'elevenlabs', 'meta'] as const
export type VoiceProvider = (typeof VOICE_PROVIDERS)[number]

/** The providers that turn voice into text; ElevenLabs only reads aloud here. */
export const STT_PROVIDERS = ['openai', 'google', 'xai'] as const
export type SttProvider = (typeof STT_PROVIDERS)[number]

/** Call engines: 'speech' listens and speaks on the device; 'realtime' talks to a provider. */
export type VoiceEngine = 'speech' | 'realtime'

/** What this server build can do; each part is still off until its switch is on. */
export const VOICE_IMPLEMENTED: {
  call: readonly VoiceEngine[]
  keys: readonly VoiceProvider[]
  realtime: readonly VoiceProvider[]
  tts: readonly VoiceProvider[]
  stt: readonly SttProvider[]
  speechVoices: readonly VoiceProvider[]
  /** Providers whose live calls the server itself carries, behind the live switch. */
  relay?: readonly VoiceProvider[]
  /** The moment a provider stops reading aloud, when it shuts down the models this build calls. */
  ttsEnds?: Partial<Record<VoiceProvider, Date>>
  /** Providers whose audio tools a Bot may use, on its maker's key. */
  audioTools?: readonly VoiceProvider[]
  /** Dictation providers beyond \`stt\`, on the person's own key. */
  dictation?: readonly DictationProvider[]
} = {
  call: [],
  keys: VOICE_PROVIDERS,
  realtime: [],
  // OpenAI's speech models are no longer offered for reading; the code stays, off, for its live model.
  tts: ['google', 'xai', 'elevenlabs'],
  stt: STT_PROVIDERS,
  speechVoices: ['google', 'xai', 'elevenlabs'],
  relay: ['openai', 'google'],
  // OpenAI shuts down tts-1, tts-1-hd and gpt-4o-mini-tts on this day, with no replacement on its
  // speech endpoint; the apps read with the device's voice from then on.
  ttsEnds: { openai: new Date('2027-01-06T00:00:00Z') },
  audioTools: ['elevenlabs'],
  dictation: DICTATION_PROVIDERS,
}

/**
 * Providers whose live models and voices this build can list and preview, behind the live switch:
 * OpenAI with GPT-Live and Google with Gemini Live. Not in the offer: no app sees live voice until
 * the server can carry a call itself.
 */
export const VOICE_LIVE_PROVIDERS: readonly VoiceProvider[] = ['openai', 'google']

export function liveProviderAllowed(settings: MexericaVoiceSettings, provider: VoiceProvider) {
  return (
    settings.enabled &&
    settings.realtime &&
    VOICE_LIVE_PROVIDERS.includes(provider) &&
    (settings.realtimeProviders ?? DEFAULT_REALTIME_PROVIDERS).some((name) => name === provider)
  )
}

/**
 * Whether the read-aloud switch list lets this provider read replies aloud. The list covers the
 * providers it names by default; any other is left to what this build implements.
 */
export function readAloudProviderAllowed(settings: MexericaVoiceSettings, provider: VoiceProvider) {
  if (!DEFAULT_READ_ALOUD_PROVIDERS.some((name) => name === provider)) return true

  return (settings.readAloudProviders ?? DEFAULT_READ_ALOUD_PROVIDERS).some(
    (name) => name === provider,
  )
}

/** Whether the dictation switch list lets this provider turn the microphone into text. */
export function dictationProviderAllowed(settings: MexericaVoiceSettings, provider: string) {
  if (provider === 'meta' && settings.metaDictationAuthorized !== true) return false

  return (settings.dictationProviders ?? DEFAULT_DICTATION_PROVIDERS).some(
    (name) => name === provider,
  )
}

export type VoiceCapabilities = {
  version: 1
  modelCatalog?: VoiceModelCatalog
  call: VoiceEngine[]
  keys: VoiceProvider[]
  realtime: VoiceProvider[]
  tts: VoiceProvider[]
  stt: VoiceProvider[]
  /** Where the person picks the model and voice that read aloud; absent on servers before it. */
  speechVoices: VoiceProvider[]
  limits: { maxCallSeconds: number; silenceSeconds: number }
  /** Live calls through the server; absent with the live switch off or no room for calls. */
  relay?: {
    protocol: number
    providers: VoiceProvider[]
    audio: string[]
    maxCallSeconds: number
    /** The silences a call may pick, in seconds, up to the server's ceiling. */
    silenceChoices?: number[]
    /** The version of Google's terms a Gemini call needs accepted, when Gemini is offered. */
    geminiTerms?: number
    /** The version of the choice to let a Gemini call reach the Bot; absent on servers before it. */
    geminiBot?: number
    /** A call may reach the Berga; absent on servers before it or off. */
    berga?: 1
    requests?: 1
    /** A call may read what already waited and take a button's yes or no; absent on servers before it. */
    cards?: 1
    /** A call from an iPhone may create an automation by place; absent on servers before it or off. */
    places?: 1
  }
  /** The Voice settings screen in blocks; absent on servers before it or with its switch off. */
  settingsV2?: true
  /** The version of each Bot's own voice, under /voice/bots; absent on servers before it or off. */
  botVoice?: 1
  botVoiceAreas?: {
    version: 1
    maxBots: 50
    dictationModels?: Record<string, string>
    tools?: { translation: boolean }
    tuning: ReturnType<typeof offeredTuning>
  }
  /** Audio tools a person gives their Bots, per service; absent on servers before them or off. */
  audioTools?: { services: VoiceProvider[]; tools: AudioTool[]; dailyLimit: number }
  /**
   * Dictation providers beyond \`stt\`, under /transcription; absent on servers before them or off.
   * Muse needs the notice under /dictation/muse-terms accepted, at \`museTerms\`.
   */
  dictation?: { providers: DictationProvider[]; museTerms?: number }
  dictationHints?: 1
  reserve?: ReserveOffer
  /** The month's use and approximate cost, under /voice/cost; absent on servers before it or off. */
  cost?: 1
}

/**
 * The offer the apps read before showing anything. Absent when the area is off, so an app sees
 * the same answer as from a server that predates voice. Lists only grow within version 1, except a
 * provider that stops reading aloud: the apps then read with the device's voice, as they always
 * did for a provider the offer does not list.
 */
export function voiceCapabilities(
  settings: MexericaVoiceSettings,
  implemented = VOICE_IMPLEMENTED,
  now = new Date(),
): VoiceCapabilities | undefined {
  if (!settings.enabled) return undefined
  const withKey = (providers: readonly VoiceProvider[]) =>
    providers.filter((provider) => implemented.keys.includes(provider))
  const forLive = (providers: readonly VoiceProvider[]) =>
    withKey(providers).filter((provider) => liveProviderAllowed(settings, provider))
  const realtime = forLive(implemented.realtime)
  const call = implemented.call.filter((engine) => engine === 'speech' || realtime.length > 0)
  const reads = (provider: VoiceProvider) => {
    const end = implemented.ttsEnds?.[provider]

    return (
      implemented.tts.includes(provider) &&
      readAloudProviderAllowed(settings, provider) &&
      !(end && now >= end)
    )
  }
  const tts = settings.tts ? withKey(implemented.tts).filter(reads) : []
  const relay = settings.maxCalls > 0 ? forLive(implemented.relay ?? []) : []
  const audio = settings.audioTools ? withKey(implemented.audioTools ?? []) : []
  const dictates = (provider: string) => dictationProviderAllowed(settings, provider)
  const stt = settings.stt ? withKey(implemented.stt).filter(dictates) : []
  // Deepgram's key is kept in the transcription vault, sealed the same way as the voice keys.
  const dictation = settings.stt
    ? (implemented.dictation ?? [])
        .filter((p) => (p === 'deepgram' ? implemented.keys.length > 0 : withKey([p]).length > 0))
        .filter(dictates)
    : []

  return {
    version: 1,
    call,
    // A key that only reads aloud, runs audio tools or dictates is asked for only while it may.
    keys: implemented.keys.filter((p) =>
      p === 'elevenlabs'
        ? tts.includes(p) || audio.includes(p) || dictation.includes(p)
        : p !== 'meta' || dictation.includes(p),
    ),
    realtime,
    tts,
    stt,
    ...((stt.includes('google') || stt.includes('xai') || dictation.includes('meta')) && {
      dictationHints: 1 as const,
    }),
    speechVoices: settings.tts ? withKey(implemented.speechVoices).filter(reads) : [],
    limits: { maxCallSeconds: settings.maxCallSeconds, silenceSeconds: settings.silenceSeconds },
    ...(settings.settingsV2 ? { settingsV2: true as const } : {}),
    ...(settings.botVoice ? { botVoice: 1 as const } : {}),
    ...(settings.cost ? { cost: 1 as const } : {}),
    ...(dictation.length
      ? {
          dictation: {
            providers: dictation,
            ...(dictation.includes('meta') ? { museTerms: MUSE_TERMS_VERSION } : {}),
          },
        }
      : {}),
    ...(audio.length
      ? {
          audioTools: {
            services: audio,
            tools: [...AUDIO_TOOLS],
            dailyLimit: settings.audioToolsDailyLimit ?? 20,
          },
        }
      : {}),
    ...(relay.length
      ? {
          relay: {
            protocol: RELAY_PROTOCOL,
            providers: relay,
            audio: [RELAY_AUDIO],
            maxCallSeconds: settings.maxCallSeconds,
            silenceChoices: SILENCE_CHOICES.filter(
              (seconds) => seconds <= settings.silenceMaxSeconds,
            ),
            ...(relay.includes('google')
              ? {
                  geminiTerms: GEMINI_TERMS_VERSION,
                  ...(settings.geminiBot ? { geminiBot: GEMINI_BOT_VERSION } : {}),
                }
              : {}),
            ...(settings.berga ? { berga: 1 as const } : {}),
            ...(settings.requests ? { requests: 1 as const } : {}),
            cards: 1 as const,
            ...(settings.places ? { places: 1 as const } : {}),
          },
        }
      : {}),
  }
}
