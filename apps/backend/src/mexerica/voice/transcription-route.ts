import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { mongoTranscriptionKeyStore } from '@/mexerica/transcription/key-store'

import type { meterVoiceUse } from '@/mexerica/metering/sources'

import { DICTATION_MODEL, dictate, dictationProvider, museWavSeconds } from './dictation'
import { dictationHints } from './dictation-hints'
import { gatewayVoiceProvider } from './model-adapter-contract'
import {
  catalogVoiceAdapter,
  legacyDictationProvider,
  modelChoiceInvalid,
  sentDictationModel,
} from './model-catalog'
import { requireMuseTerms } from './muse-terms'
import { indicateReserve, meteredVoiceUpstream, runReserveOperation } from './reserve-operation'
import { reserveWorkingKey } from './reserve-preferences'
import { TRANSCRIPTION, TRANSCRIPTION_TIMEOUT_MS, transcribe } from './transcription'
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
import type { GatewayVoiceProvider, VoiceModelAdapter } from './model-adapter-contract'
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
    voiceModelAdapters?: readonly VoiceModelAdapter[]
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
  const providerOf = (value: string) => legacyDictationProvider(value, options.offer())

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
      const catalogChoice = (provider: string, model: unknown) =>
        options
          .offer()
          ?.modelCatalog?.stt.find((entry) => entry.provider === provider && entry.model === model)
      const explicit = sentDictationModel(body, options.offer()?.modelCatalog)
      const selectedProvider =
        explicit?.provider ?? (typeof body.provider === 'string' ? body.provider : '')
      const provider =
        gatewayVoiceProvider(selectedProvider) && explicit
          ? selectedProvider
          : providerOf(selectedProvider)
      const prompt = transcriptionPrompt(body.prompt)
      const hints = dictationHints(body.hintsVersion, body.languageHint, prompt)
      const checked = recordingChecked(body.file, provider)

      if (explicit?.audioFormats && !explicit.audioFormats.includes(checked.extension))
        throw new AppError(415, 'voice_audio_invalid', 'This recording format is not supported')
      if (explicit?.maxSeconds && sentSeconds(body.seconds) > explicit.maxSeconds)
        throw new AppError(
          413,
          'voice_recording_too_long',
          'The recording is too long for this provider',
        )
      const vault = provider === 'deepgram' ? dictationKeys : deps.store
      const stored = await reserveWorkingKey(vault, userId, provider)

      const audio = await recordingOf(checked.file, provider)

      if (provider === 'meta')
        await requireMuseTerms(options.museTerms, userId, body.museTermsVersion)
      const key = deps.sealer.open(stored.secret)
      const run = async (
        attempt: {
          provider: SttProvider | DictationProvider | GatewayVoiceProvider
          model?: string
          prepared: typeof audio
          stored: StoredVoiceKey
          key: string
        },
        signal: AbortSignal,
        recheck?: () => Promise<void>,
      ) => {
        const { provider: target, prepared, stored: credential } = attempt
        const model =
          attempt.model ??
          (dictationProvider(target)
            ? DICTATION_MODEL[target]
            : gatewayVoiceProvider(target)
              ? undefined
              : TRANSCRIPTION[target].model)
        const adapter = attempt.model
          ? catalogVoiceAdapter(deps.voiceModelAdapters, target)?.stt
          : undefined
        const useAdapter = adapter?.models.some((choice) => choice.model === model) === true
        const attemptVault = target === 'deepgram' ? dictationKeys : deps.store
        const requestId = randomUUID()
        let billedSeconds: number | undefined
        let accepted = false
        let ok = false
        const upstream = meteredVoiceUpstream(deps.upstream, () => {
          accepted = true
        })
        const checkAccess = async () => {
          if (attempt.model && !catalogChoice(target, attempt.model)) throw modelChoiceInvalid()
          if (!gatewayVoiceProvider(target)) providerOf(target)
          if (
            (await reserveWorkingKey(attemptVault, userId, target)).revision !== credential.revision
          )
            throw new AppError(409, 'voice_key_missing', 'The voice key changed; try again')
          if (target === 'meta')
            await requireMuseTerms(options.museTerms, userId, body.museTermsVersion)
          if (await deps.deletionPending(userId))
            throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
          signal.throwIfAborted()
        }

        try {
          await recheck?.()
          await checkAccess()
          const value = await (async () => {
            if (useAdapter && adapter && model) {
              const output = await adapter.transcribe({
                key: attempt.key,
                model,
                audio: prepared,
                upstream,
                prompt,
                signal: AbortSignal.any([signal, AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MS)]),
                hints,
              })

              billedSeconds = output.seconds

              return { text: output.text, language: output.language ?? null }
            }
            if (gatewayVoiceProvider(target)) throw modelChoiceInvalid()

            return dictationProvider(target)
              ? dictate(target, attempt.key, prepared, upstream, signal, hints, attempt.model)
              : transcribe(target, attempt.key, prepared, upstream, prompt, signal, hints)
          })().catch(async (error: unknown) => {
            if (target !== 'deepgram') return options.markIfRefused(credential)(error)
            if ((error as { code?: unknown }).code === 'voice_key_invalid')
              await attemptVault.mark(userId, target, credential.revision, 'invalid', deps.now())
            throw error
          })

          ok = true
          await checkAccess()

          return value
        } finally {
          if (accepted)
            void deps.meterVoice?.({
              requestId,
              service: 'voice-dictation',
              provider: target,
              model: model ?? null,
              payerUserId: userId,
              units: {
                seconds:
                  target === 'meta'
                    ? Math.round(museWavSeconds(prepared.bytes) ?? 0)
                    : (billedSeconds ?? sentSeconds(body.seconds)),
              },
              ok,
              at: deps.now(),
            })
        }
      }
      const selected = {
        provider,
        prepared: audio,
        stored,
        key,
        ...(typeof explicit?.model === 'string' && { model: explicit.model }),
      }

      if (gatewayVoiceProvider(provider)) return c.json(await run(selected, c.req.raw.signal))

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
        (signal) => run(selected, signal),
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
