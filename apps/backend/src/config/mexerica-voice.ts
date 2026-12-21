import { bool, boundedInt, optional } from './env'

export const DEFAULT_REALTIME_PROVIDERS = ['openai'] as const

/** The providers that may read replies aloud, all of them unless the switch list says otherwise. */
export const DEFAULT_READ_ALOUD_PROVIDERS = [
  'google',
  'xai',
  'elevenlabs',
  'openai',
  'deepgram',
  'openrouter',
  'vercel',
] as const

/** The providers a person may pick to transcribe audio and video: Mamute, the default, and Deepgram. */
export const DEFAULT_TRANSCRIPTION_PROVIDERS = ['mamute', 'deepgram'] as const

/**
 * The providers a person may pick to turn the microphone into text: the first three and the ones
 * added with their own key (Deepgram, ElevenLabs Scribe, Meta's Muse).
 */
export const DEFAULT_DICTATION_PROVIDERS = [
  'openai',
  'google',
  'xai',
  'deepgram',
  'elevenlabs',
  'meta',
  'openrouter',
  'vercel',
] as const

/** A comma-separated list of providers, or the default when the variable is not set. */
function providerList(value: string | undefined, fallback: readonly string[]): readonly string[] {
  if (value === undefined) return fallback

  return [
    ...new Set(
      value
        .split(',')
        .map((provider) => provider.trim())
        .filter(Boolean),
    ),
  ]
}

/**
 * Mexerica voice: every switch is off until the area is tested for real. The limits are the
 * factory ceilings a call never passes, whatever the person picks.
 */
export type MexericaVoiceSettings = {
  enabled: boolean
  realtime: boolean
  realtimeProviders?: readonly string[]
  /**
   * The providers that may read replies aloud while read aloud is on. An empty list keeps only
   * the computer's own voice.
   */
  readAloudProviders?: readonly string[]
  /**
   * The providers a person may pick to transcribe audio and video: both by default. A choice
   * outside the list is refused with its own error, never sent to another provider.
   */
  transcriptionProviders?: readonly string[]
  /**
   * The providers a person may pick for dictation: all of them by default. A provider outside the
   * list is neither offered nor called, and a request for it is refused with its own error.
   */
  dictationProviders?: readonly string[]
  metaDictationAuthorized?: boolean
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
  /**
   * Lets a person give their Bots audio tools with their own provider key (ElevenLabs first). On by
   * default; off, the apps keep showing the tools as coming soon, as with a server that predates them.
   */
  audioTools?: boolean
  /** The audio tool calls one Bot may make per day, on its maker's key. */
  audioToolsDailyLimit?: number
  /**
   * Lets a live call reach the Berga, to be asked about the work only: in a voice turn it reads its
   * overview and every tool that acts refuses. On by default with the voice area; off, the Berga
   * only takes typed requests, as on a server that predates this.
   */
  berga?: boolean
  /**
   * Lets a person give, in the app and before a call, what the Berga may do by voice in that one
   * call (voice/relay/berga-drive.ts). A switch of its own, on by default, and only with `berga`.
   */
  bergaActs?: boolean
  /**
   * Narrows that switch to some people, for an emergency: `team:person` pairs, as their
   * 24-character ids. Not set, it is on for everyone. Set, it is on for those pairs only; anything
   * in it that is not such a pair is dropped, so a list with nothing valid is nobody, never everyone.
   */
  bergaActsFor?: readonly string[]
  /**
   * Shows each person their month of voice use on their own keys, its approximate cost at the
   * providers' list prices, and an optional monthly cap. On by default; off, the apps show none of
   * it and no cap is applied, as with a server that predates it.
   */
  cost?: boolean
}

const PAIR = /^[a-f0-9]{24}:[a-f0-9]{24}$/u
const pairs = (raw?: string) => [
  ...new Set(
    (raw ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => PAIR.test(entry)),
  ),
]

/** Whether this person, in this team, may give the Berga what to do by voice and have it used. */
export const bergaActsAllowed = (
  settings: Pick<MexericaVoiceSettings, 'berga' | 'bergaActs' | 'bergaActsFor'>,
  teamId: string | undefined,
  userId: string,
) =>
  settings.berga === true &&
  settings.bergaActs === true &&
  (settings.bergaActsFor === undefined ||
    (Boolean(teamId) && settings.bergaActsFor.includes(`${teamId}:${userId}`)))

export function mexericaVoiceConfig(): MexericaVoiceSettings {
  const enabled = bool('MEXERICA_VOICE', false)
  const listed = optional('MEXERICA_VOICE_BERGA_ACTS_ALLOWLIST')?.trim()

  return {
    enabled,
    realtime: enabled && bool('MEXERICA_VOICE_REALTIME', false),
    realtimeProviders: providerList(
      optional('MEXERICA_VOICE_REALTIME_PROVIDERS'),
      DEFAULT_REALTIME_PROVIDERS,
    ),
    readAloudProviders: providerList(
      optional('MEXERICA_VOICE_READ_ALOUD_PROVIDERS'),
      DEFAULT_READ_ALOUD_PROVIDERS,
    ),
    transcriptionProviders: providerList(
      optional('MEXERICA_VOICE_TRANSCRIPTION_PROVIDERS'),
      DEFAULT_TRANSCRIPTION_PROVIDERS,
    ),
    dictationProviders: providerList(
      optional('MEXERICA_VOICE_DICTATION_PROVIDERS'),
      DEFAULT_DICTATION_PROVIDERS,
    ),
    metaDictationAuthorized: enabled && bool('MEXERICA_VOICE_META_DICTATION_AUTHORIZED', false),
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
    audioTools: enabled && bool('MEXERICA_VOICE_AUDIO_TOOLS', true),
    audioToolsDailyLimit: boundedInt('MEXERICA_VOICE_AUDIO_TOOLS_DAILY_LIMIT', 20, {
      min: 1,
      max: 1000,
    }),
    berga: enabled && bool('MEXERICA_VOICE_BERGA', true),
    bergaActs:
      enabled && bool('MEXERICA_VOICE_BERGA', true) && bool('MEXERICA_VOICE_BERGA_ACTS', true),
    ...(listed ? { bergaActsFor: pairs(listed) } : {}),
    cost: enabled && bool('MEXERICA_VOICE_COST', true),
  }
}
