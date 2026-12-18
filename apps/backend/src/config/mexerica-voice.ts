import { bool, boundedInt, optional } from './env'

export const DEFAULT_REALTIME_PROVIDERS = ['openai'] as const

/**
 * Mexerica voice: every switch is off until the area is tested for real. The limits are the
 * factory ceilings a call never passes, whatever the person picks.
 */
export type MexericaVoiceSettings = {
  enabled: boolean
  realtime: boolean
  realtimeProviders?: readonly string[]
  tts: boolean
  stt: boolean
  maxCallSeconds: number
  /** Silence before a call ends when the person picked nothing. */
  silenceSeconds: number
  /** The longest silence a person may pick. */
  silenceMaxSeconds: number
  /** Live calls this process carries at once; 0 turns the relay off. */
  maxCalls: number
  /** Live calls one person may have open at once. */
  maxCallsPerPerson: number
  /**
   * Lets a Gemini call reach the Bot for a person who allowed it. Off until it is proven with the
   * real provider: while off the choice is neither offered nor taken, and a Gemini call only talks.
   */
  geminiBot?: boolean
  /**
   * Announces the Voice settings screen in blocks to the apps. On by default; off, the apps keep
   * the earlier screen, as they do with a server that predates it.
   */
  settingsV2?: boolean
  /**
   * Lets each Bot keep its own voice. On by default; off, the apps show no voice per Bot, as they
   * do with a server that predates it, and every Bot follows the account's choices.
   */
  botVoice?: boolean
}

export function mexericaVoiceConfig(): MexericaVoiceSettings {
  const enabled = bool('MEXERICA_VOICE', false)
  const realtimeProviders = optional('MEXERICA_VOICE_REALTIME_PROVIDERS')

  return {
    enabled,
    realtime: enabled && bool('MEXERICA_VOICE_REALTIME', false),
    realtimeProviders:
      realtimeProviders === undefined
        ? DEFAULT_REALTIME_PROVIDERS
        : [
            ...new Set(
              realtimeProviders
                .split(',')
                .map((provider) => provider.trim())
                .filter(Boolean),
            ),
          ],
    tts: enabled && bool('MEXERICA_VOICE_TTS', false),
    stt: enabled && bool('MEXERICA_VOICE_STT', false),
    maxCallSeconds:
      Math.floor(boundedInt('MEXERICA_VOICE_MAX_CALL_SECONDS', 1800, { min: 60, max: 7200 }) / 60) *
      60,
    silenceSeconds: boundedInt('MEXERICA_VOICE_SILENCE_SECONDS', 60, { min: 10, max: 900 }),
    silenceMaxSeconds: boundedInt('MEXERICA_VOICE_SILENCE_MAX_SECONDS', 300, {
      min: 30,
      max: 900,
    }),
    maxCalls: boundedInt('MEXERICA_VOICE_MAX_CALLS', 20, { min: 0, max: 1000 }),
    maxCallsPerPerson: boundedInt('MEXERICA_VOICE_MAX_CALLS_PER_PERSON', 1, { min: 1, max: 10 }),
    geminiBot: enabled && bool('MEXERICA_VOICE_GEMINI_BOT', false),
    settingsV2: bool('MEXERICA_VOICE_SETTINGS_V2', true),
    botVoice: bool('MEXERICA_VOICE_BOT_VOICE', true),
  }
}
