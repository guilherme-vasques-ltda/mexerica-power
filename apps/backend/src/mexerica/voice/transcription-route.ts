import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { mongoTranscriptionKeyStore } from '@/mexerica/transcription/key-store'

import type { meterVoiceUse } from '@/mexerica/metering/sources'

import { STT_PROVIDERS } from './capabilities'
import { DICTATION_MODEL, dictate, dictationProvider, museWavSeconds } from './dictation'
import { mongoTermsStore } from './relay/gemini-terms'
import { mountMuseTerms, requireMuseTerms } from './muse-terms'
import { TRANSCRIPTION, transcribe } from './transcription'
import {
  recordingChecked,
  recordingOf,
  transcriptionBodyLimit,
  transcriptionPrompt,
  transcriptionQuotaFor,
} from './transcription-upload'

import type { SttProvider, VoiceCapabilities } from './capabilities'
import type { DictationProvider } from './dictation'
import type { StoredVoiceKey, Upstream, VoiceKeySealer, VoiceKeyStore } from './keys'
import type { MuseTermsStore } from './muse-terms'
import type { VoiceApp } from './routes'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { MiddlewareHandler } from 'hono'

/** Where dictation finds what it needs beyond the voice keys; stand-ins in tests. */
export type DictationDeps = {
  /** The transcription vault, where the person's Deepgram key is saved once for both uses. */
  dictationKeys?: Pick<VoiceKeyStore, 'get' | 'mark'>
  museTerms?: MuseTermsStore
  /** Keeps how long each dictation was in the usage record, counts only. */
  meterVoice?: typeof meterVoiceUse
}

/** The longest take the record believes the app about: half an hour, past any provider's limit. */
const MAX_TAKE_SECONDS = 1800

/** The take's length the app sent, within reason; a wrong number only moves the person's own estimate. */
export function sentSeconds(value: unknown): number {
  const seconds = typeof value === 'string' ? Number(value) : NaN

  return Number.isFinite(seconds) && seconds > 0
    ? Math.min(Math.round(seconds), MAX_TAKE_SECONDS)
    : 0
}

type RouteDeps = DictationDeps & {
  store: VoiceKeyStore
  sealer: VoiceKeySealer
  upstream: Upstream
  now: () => Date
}

const unavailable = () =>
  new AppError(
    409,
    'voice_dictation_provider_unavailable',
    'This provider is not offered for dictation on this server',
  )

/**
 * The microphone's text on the person's own key: the first providers (OpenAI, Google, Grok) and
 * those added later (Deepgram, ElevenLabs Scribe, Muse). Only a provider the offer lists is called,
 * never another in its place; the recording is read into memory, sent once and not kept.
 */
export function mountTranscriptionRoute(
  app: VoiceApp,
  settings: MexericaVoiceSettings,
  deps: RouteDeps,
  options: {
    offer: () => VoiceCapabilities | undefined
    guard: MiddlewareHandler
    reserve: (userId: string) => Promise<boolean>
    markIfRefused: (stored: StoredVoiceKey) => (error: unknown) => Promise<never>
  },
) {
  const dictationKeys = deps.dictationKeys ?? mongoTranscriptionKeyStore()
  const museTerms = deps.museTerms ?? mongoTermsStore('museTerms')
  const providerOf = (value: string): SttProvider | DictationProvider => {
    const offer = options.offer()
    const stt = STT_PROVIDERS.find((name) => name === value)

    if (stt) {
      if (!offer?.stt.includes(stt)) throw unavailable()

      return stt
    }
    if (!dictationProvider(value)) throw new AppError(404, 'not_found', 'Unknown voice provider')
    if (!offer?.dictation?.providers.includes(value)) throw unavailable()

    return value
  }

  mountMuseTerms(app, options.guard, museTerms)
  app.post(
    '/transcription',
    options.guard,
    transcriptionQuotaFor(settings.stt, options.reserve),
    transcriptionBodyLimit,
    async (c) => {
      const userId = c.get('userId')
      const body = await c.req.parseBody().catch(() => {
        throw new AppError(400, 'invalid_input', 'A recording is required')
      })
      const provider = providerOf(typeof body.provider === 'string' ? body.provider : '')
      const checked = recordingChecked(body.file, provider)
      const vault = provider === 'deepgram' ? dictationKeys : deps.store
      const stored = await vault.get(userId, provider)

      if (stored?.status !== 'ok') {
        throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')
      }
      if (provider === 'meta') await requireMuseTerms(museTerms, userId)
      const audio = await recordingOf(checked.file, provider)
      const key = deps.sealer.open(stored.secret)
      const signal = c.req.raw.signal
      // Muse's length is read from its WAV; the others take the length the app measured.
      const meter = () =>
        void deps.meterVoice?.({
          requestId: randomUUID(),
          service: 'voice-dictation',
          provider,
          model: dictationProvider(provider)
            ? DICTATION_MODEL[provider]
            : TRANSCRIPTION[provider].model,
          payerUserId: userId,
          units: {
            seconds:
              provider === 'meta'
                ? Math.round(museWavSeconds(audio.bytes) ?? 0)
                : sentSeconds(body.seconds),
          },
          at: deps.now(),
        })

      if (!dictationProvider(provider)) {
        const said = await transcribe(
          provider,
          key,
          audio,
          deps.upstream,
          transcriptionPrompt(body.prompt),
          signal,
        ).catch(options.markIfRefused(stored))

        meter()

        return c.json(said)
      }
      const transcript = await dictate(provider, key, audio, deps.upstream, signal).catch(
        async (error: unknown) => {
          if ((error as { code?: unknown }).code === 'voice_key_invalid') {
            await vault.mark(userId, provider, stored.revision, 'invalid', deps.now())
          }
          throw error
        },
      )

      meter()

      return c.json(transcript)
    },
  )
}
