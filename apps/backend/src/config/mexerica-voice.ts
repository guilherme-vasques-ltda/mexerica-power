import { bool, boundedInt } from './env'

/**
 * Mexerica voice: every switch is off until the area is tested for real. The limits are the
 * factory ceilings a call never passes, whatever the person picks.
 */
export type MexericaVoiceSettings = {
  enabled: boolean
  realtime: boolean
  tts: boolean
  stt: boolean
  maxCallSeconds: number
  silenceSeconds: number
  /** Live calls this process carries at once; 0 turns the relay off. */
  maxCalls: number
  /** Live calls one person may have open at once. */
  maxCallsPerPerson: number
}

export function mexericaVoiceConfig(): MexericaVoiceSettings {
  const enabled = bool('MEXERICA_VOICE', false)

  return {
    enabled,
    realtime: enabled && bool('MEXERICA_VOICE_REALTIME', false),
    tts: enabled && bool('MEXERICA_VOICE_TTS', false),
    stt: enabled && bool('MEXERICA_VOICE_STT', false),
    maxCallSeconds:
      Math.floor(boundedInt('MEXERICA_VOICE_MAX_CALL_SECONDS', 1800, { min: 60, max: 7200 }) / 60) *
      60,
    silenceSeconds: boundedInt('MEXERICA_VOICE_SILENCE_SECONDS', 60, { min: 10, max: 900 }),
    maxCalls: boundedInt('MEXERICA_VOICE_MAX_CALLS', 20, { min: 0, max: 1000 }),
    maxCallsPerPerson: boundedInt('MEXERICA_VOICE_MAX_CALLS_PER_PERSON', 1, { min: 1, max: 10 }),
  }
}
