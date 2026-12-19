import { Hono } from 'hono'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { ACCOUNT_VOICE_ID, ACCOUNT_VOICE_PROVIDERS } from './account-voices'
import { accountDeletionRequested } from './key-store'

import type { DelegateWait } from './relay/berga-delegate-store'
import type { AccountVoices } from './account-voices'
import type { VoiceProvider } from './capabilities'
import type { AuthVariables } from '@/middleware/auth'

/** The model and voice that read aloud for one provider; a provider without models has none. */
export type SpeechChoice = { model: string | null; voice: string }

/**
 * The models and voices each provider offers for reading aloud, first of each the default. A fixed
 * list, so a person can only pick what this build knows how to ask for. ElevenLabs reads with the
 * voices already in the person's account, listed with their key (account-voices.ts).
 */
export const SPEECH_VOICES: Record<VoiceProvider, { models: string[]; voices: string[] }> = {
  openai: {
    models: ['gpt-4o-mini-tts'],
    voices: [
      'marin',
      'cedar',
      'alloy',
      'ash',
      'ballad',
      'coral',
      'echo',
      'fable',
      'nova',
      'onyx',
      'sage',
      'shimmer',
      'verse',
    ],
  },
  google: {
    models: ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'],
    voices: [
      'Kore',
      'Zephyr',
      'Puck',
      'Charon',
      'Fenrir',
      'Leda',
      'Orus',
      'Aoede',
      'Callirrhoe',
      'Autonoe',
      'Enceladus',
      'Iapetus',
      'Umbriel',
      'Algieba',
      'Despina',
      'Erinome',
      'Algenib',
      'Rasalgethi',
      'Laomedeia',
      'Achernar',
      'Alnilam',
      'Schedar',
      'Gacrux',
      'Pulcherrima',
      'Achird',
      'Zubenelgenubi',
      'Vindemiatrix',
      'Sadachbia',
      'Sadaltager',
      'Sulafat',
    ],
  },
  xai: {
    models: [],
    voices: [
      'eve',
      'ara',
      'leo',
      'rex',
      'sal',
      'carina',
      'zagan',
      'helix',
      'orion',
      'luna',
      'iris',
      'altair',
      'zenith',
      'perseus',
      'helios',
      'lux',
      'kepler',
      'rigel',
      'cosmo',
      'celeste',
      'ursa',
      'sirius',
      'lumen',
      'castor',
      'naksh',
      'atlas',
      'aurora',
      'liora',
    ],
  },
  elevenlabs: { models: ['eleven_v4_turbo', 'eleven_v4'], voices: [] },
  // Meta does not read aloud here; its key only dictates.
  meta: { models: [], voices: [] },
}

export function defaultSpeechChoice(provider: VoiceProvider): SpeechChoice {
  const { models, voices } = SPEECH_VOICES[provider]

  return { model: models[0] ?? null, voice: voices[0] ?? '' }
}

const listed = (list: string[], value: unknown) =>
  typeof value === 'string' && list.includes(value) ? value : null

/** A voice this build may ask for: one listed, or one shaped like an account voice id. */
const voiceOf = (provider: VoiceProvider, value: unknown) =>
  ACCOUNT_VOICE_PROVIDERS.includes(provider)
    ? typeof value === 'string' && ACCOUNT_VOICE_ID.test(value)
      ? value
      : null
    : listed(SPEECH_VOICES[provider].voices, value)

/** A saved choice still offered, part by part; whatever this build no longer lists is the default. */
export function speechChoiceOf(provider: VoiceProvider, saved: unknown): SpeechChoice {
  const fallback = defaultSpeechChoice(provider)
  const { models } = SPEECH_VOICES[provider]
  const { model, voice } = (saved ?? {}) as { model?: unknown; voice?: unknown }

  return {
    model: models.length ? (listed(models, model) ?? fallback.model) : null,
    voice: voiceOf(provider, voice) ?? fallback.voice,
  }
}

/** A choice sent by an app: refused unless the voice, and the model where there are models, are listed. */
export function sentSpeechChoice(provider: VoiceProvider, sent: unknown): SpeechChoice {
  const { models } = SPEECH_VOICES[provider]
  const { model, voice } = (sent ?? {}) as { model?: unknown; voice?: unknown }
  const pickedModel = models.length ? (model == null ? models[0] : listed(models, model)) : null

  if (
    !voiceOf(provider, voice) ||
    (models.length > 0 && !pickedModel) ||
    (!models.length && model != null)
  ) {
    throw new AppError(422, 'voice_choice_invalid', 'This model or voice is not offered')
  }

  return { model: pickedModel ?? null, voice: voice as string }
}

export type SpeechChoiceStore = {
  saved(userId: string): Promise<Partial<Record<VoiceProvider, unknown>>>
  save(userId: string, provider: VoiceProvider, choice: SpeechChoice): Promise<void>
}

type PreferenceDoc = {
  _id: string
  speech?: Partial<Record<VoiceProvider, SpeechChoice>>
  /** Google's terms for Gemini calls, accepted by the person (relay/gemini-terms.ts). */
  geminiTerms?: { version: number; acceptedAt: Date }
  /** The notice about Meta before Muse dictation, accepted by the person (muse-terms.ts). */
  museTerms?: { version: number; acceptedAt: Date }
  /** Whether Gemini calls may reach the person's Bot (relay/gemini-bot.ts). */
  geminiBot?: { version: number; allowed: boolean; decidedAt: Date }
  /** What the person lets the Berga do by voice in one call (relay/berga-drive.ts). */
  bergaDrive?: {
    version: number
    teamId: string
    bots: string[]
    actions: ('task' | 'event')[]
    grantedAt: Date
    expiresAt: Date
    callId?: string
    /** The request waiting for that call's yes, and how many it confirmed (relay/berga-delegate-store.ts). */
    waiting?: DelegateWait
    confirmed?: number
  }
  updatedAt: Date
}

/** Each person's read-aloud model and voice per provider, in a collection of Mexerica's own. */
export const voicePreferenceCollection = () =>
  db().collection<PreferenceDoc>('mexerica_voice_preferences')

/**
 * A choice saved while the account's deletion is asked for, still running or already done, never
 * outlives it: the request is checked after the write, so a save that lands after the last
 * cleanup removes itself instead of surviving the receipt.
 */
export function mongoSpeechChoiceStore(
  deletionRequested = accountDeletionRequested,
): SpeechChoiceStore {
  return {
    saved: async (userId) =>
      (await voicePreferenceCollection().findOne({ _id: userId }, { projection: { speech: 1 } }))
        ?.speech ?? {},
    save: async (userId, provider, choice) => {
      await voicePreferenceCollection().updateOne(
        { _id: userId },
        { $set: { [`speech.${provider}`]: choice, updatedAt: new Date() } },
        { upsert: true },
      )
      if (!(await deletionRequested(userId))) return
      await voicePreferenceCollection().deleteOne({ _id: userId })
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    },
  }
}

/**
 * The choice that reads: one sent with the request, as the preview does, or else the saved one.
 * A text read with a sent choice does not save it.
 */
export async function speechChoiceFor(
  store: SpeechChoiceStore,
  userId: string,
  provider: VoiceProvider,
  body: { model?: unknown; voice?: unknown } | null,
): Promise<SpeechChoice> {
  if (body?.voice !== undefined || body?.model !== undefined)
    return sentSpeechChoice(provider, body)

  return speechChoiceOf(provider, (await store.saved(userId))[provider])
}

/**
 * The offered models and voices with the person's choice, and where it is saved. A provider read
 * with the person's own voices lists them with their key, and is left out while it cannot.
 */
export function speechVoiceRoutes(
  providers: () => VoiceProvider[],
  providerOf: (value: string) => VoiceProvider,
  store: SpeechChoiceStore,
  account: AccountVoices = () => Promise.resolve([]),
) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const offered = (value: string) => {
    const provider = providerOf(value)

    if (!providers().includes(provider))
      throw new AppError(404, 'not_found', 'Unknown voice provider')

    return provider
  }

  app.use('*', async (_c, next) => {
    if (!providers().length) throw new AppError(404, 'not_found', 'Voice choice is not available')
    await next()
  })
  const entry = async (userId: string, provider: VoiceProvider, saved: unknown) => {
    const chosen = speechChoiceOf(provider, saved)

    if (!ACCOUNT_VOICE_PROVIDERS.includes(provider))
      return [[provider, { ...SPEECH_VOICES[provider], chosen }]]
    const voices = await account(userId, provider).catch(() => [])

    if (!voices.length) return []
    const ids = voices.map((voice) => voice.id)
    const voice = ids.includes(chosen.voice) ? chosen.voice : ids[0]
    const labels = Object.fromEntries(voices.map((v) => [v.id, v.name]))

    return [
      [provider, { ...SPEECH_VOICES[provider], voices: ids, labels, chosen: { ...chosen, voice } }],
    ]
  }

  app.get('/', async (c) => {
    const userId = c.get('userId')
    const saved = await store.saved(userId)
    const entries = await Promise.all(
      providers().map((provider) => entry(userId, provider, saved[provider])),
    )

    return c.json({ voices: Object.fromEntries(entries.flat()) })
  })
  app.put('/:provider', async (c) => {
    const provider = offered(c.req.param('provider'))
    const chosen = sentSpeechChoice(provider, await c.req.json().catch(() => null))

    if (
      ACCOUNT_VOICE_PROVIDERS.includes(provider) &&
      !(await account(c.get('userId'), provider)).some((voice) => voice.id === chosen.voice)
    )
      throw new AppError(422, 'voice_choice_invalid', 'This voice is not in your account')

    await store.save(c.get('userId'), provider, chosen)

    return c.json({ chosen })
  })

  return app
}
