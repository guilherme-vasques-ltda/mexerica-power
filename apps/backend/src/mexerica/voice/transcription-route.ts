import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { mongoTranscriptionKeyStore } from '@/mexerica/transcription/key-store'

import type { meterVoiceUse } from '@/mexerica/metering/sources'

import { STT_PROVIDERS } from './capabilities'
import {
  DICTATION_MODEL,
  dictate,
  dictationProvider,
  dictationUnavailable,
  museWavSeconds,
} from './dictation'
import { dictationHints } from './dictation-hints'
import { requireMuseTerms } from './muse-terms'
import { indicateReserve, meteredVoiceUpstream, runReserveOperation } from './reserve-operation'
import { reserveWorkingKey } from './reserve-preferences'
import { TRANSCRIPTION, transcribe } from './transcription'
import {
  recordingChecked,
  recordingOf,
  transcriptionBodyLimit,
  transcriptionPrompt,
  transcriptionQuotaFor,
} from './transcription-upload'
import { operationReserveRevision, reserveFailed } from './voice-reserve'

import type { SttProvider, VoiceCapabilities } from './capabilities'
import type { DictationProvider } from './dictation'
import type { StoredVoiceKey, Upstream, VoiceKeySealer, VoiceKeyStore } from './keys'
import type { MuseTermsStore } from './muse-terms'
import type { ReserveOperationDeps } from './reserve-operation'
import type { ReservePreferences } from './reserve-preferences'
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

type RouteDeps = DictationDeps &
  ReserveOperationDeps & {
    store: VoiceKeyStore
    sealer: VoiceKeySealer
    upstream: Upstream
    now: () => Date
    reservePreferences?: ReservePreferences
  }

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
    museTerms: MuseTermsStore
    guard: MiddlewareHandler
    reserve: (userId: string) => Promise<boolean>
    markIfRefused: (stored: StoredVoiceKey) => (error: unknown) => Promise<never>
  },
) {
  const dictationKeys = deps.dictationKeys ?? mongoTranscriptionKeyStore()
  const providerOf = (value: string): SttProvider | DictationProvider => {
    const offer = options.offer()
    const stt = STT_PROVIDERS.find((name) => name === value)

    if (stt) {
      if (!offer?.stt.includes(stt)) throw dictationUnavailable()

      return stt
    }
    if (!dictationProvider(value)) throw new AppError(404, 'not_found', 'Unknown voice provider')
    if (!offer?.dictation?.providers.includes(value)) throw dictationUnavailable()

    return value
  }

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
      const prompt = transcriptionPrompt(body.prompt)
      const hints = dictationHints(body.hintsVersion, body.languageHint, prompt)
      const checked = recordingChecked(body.file, provider)
      const vault = provider === 'deepgram' ? dictationKeys : deps.store
      const stored = await reserveWorkingKey(vault, userId, provider)

      const audio = await recordingOf(checked.file, provider)

      if (provider === 'meta')
        await requireMuseTerms(options.museTerms, userId, body.museTermsVersion)
      const key = deps.sealer.open(stored.secret)
      const run = async (
        attempt: {
          provider: typeof provider
          prepared: typeof audio
          stored: StoredVoiceKey
          key: string
        },
        signal: AbortSignal,
        recheck?: () => Promise<void>,
      ) => {
        const { provider: target, prepared, stored: credential } = attempt
        const attemptVault = target === 'deepgram' ? dictationKeys : deps.store
        const requestId = randomUUID()
        let accepted = false
        let ok = false
        const upstream = meteredVoiceUpstream(deps.upstream, () => {
          accepted = true
        })
        const checkAccess = async () => {
          providerOf(target)
          if (
            (await reserveWorkingKey(attemptVault, userId, target)).revision !== credential.revision
          )
            throw new AppError(409, 'voice_key_missing', 'The voice key changed; try again')
          if (target === 'meta')
            await requireMuseTerms(options.museTerms, userId, body.museTermsVersion)
          signal.throwIfAborted()
        }

        try {
          await recheck?.()
          await checkAccess()
          const value = dictationProvider(target)
            ? await dictate(target, attempt.key, prepared, upstream, signal, hints).catch(
                async (error: unknown) => {
                  if ((error as { code?: unknown }).code === 'voice_key_invalid')
                    await attemptVault.mark(
                      userId,
                      target,
                      credential.revision,
                      'invalid',
                      deps.now(),
                    )
                  throw error
                },
              )
            : await transcribe(
                target,
                attempt.key,
                prepared,
                upstream,
                prompt,
                signal,
                hints,
              ).catch(options.markIfRefused(credential))

          ok = true
          await checkAccess()

          return value
        } finally {
          if (accepted)
            void deps.meterVoice?.({
              requestId,
              service: 'voice-dictation',
              provider: target,
              model: dictationProvider(target)
                ? DICTATION_MODEL[target]
                : TRANSCRIPTION[target].model,
              payerUserId: userId,
              units: {
                seconds:
                  target === 'meta'
                    ? Math.round(museWavSeconds(prepared.bytes) ?? 0)
                    : sentSeconds(body.seconds),
              },
              ok,
              at: deps.now(),
            })
        }
      }
      const { value: transcript, usedReserve } = await runReserveOperation(
        c,
        deps,
        {
          area: 'dictation',
          primary: provider,
          revision: operationReserveRevision(
            typeof body.reserveVersion === 'string' ? body.reserveVersion : undefined,
            body.reserveRevision,
          ),
          offer: () => options.offer()?.reserve,
          costOn: settings.cost === true,
          saved: async () => (await deps.reservePreferences?.read(userId, 'dictation')) ?? null,
        },
        (signal) => run({ provider, prepared: audio, stored, key }, signal),
        async (choice, signal, confirm) => {
          const target = providerOf(choice.provider)
          const targetVault = target === 'deepgram' ? dictationKeys : deps.store
          const credential = await reserveWorkingKey(targetVault, userId, target)
          const alternate = recordingChecked(checked.file, target)
          const prepared = await recordingOf(alternate.file, target)

          if (!(await options.reserve(userId)))
            throw new AppError(
              429,
              'voice_transcription_limited',
              'Too many recordings; try again later',
            )
          const alternateKey = deps.sealer.open(credential.secret)

          return run(
            { provider: target, prepared, stored: credential, key: alternateKey },
            signal,
            async () => {
              if ((await reserveWorkingKey(vault, userId, provider)).revision !== stored.revision)
                throw reserveFailed()
              if (
                (await reserveWorkingKey(targetVault, userId, target)).revision !==
                credential.revision
              )
                throw reserveFailed()
              await confirm()
            },
          )
        },
      )

      if (usedReserve) indicateReserve(c)

      return c.json(transcript)
    },
  )
}
