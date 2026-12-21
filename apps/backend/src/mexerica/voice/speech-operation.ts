import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { mongoTranscriptionKeyStore } from '@/mexerica/transcription/key-store'

import { voiceProvider } from './keys'
import { catalogVoiceAdapter, modelChoiceInvalid } from './model-catalog'
import { meteredVoiceUpstream } from './reserve-operation'
import { reserveWorkingKey } from './reserve-preferences'
import { cappedSpeech, SPEECH_MAX_AUDIO_BYTES, SPEECH_TIMEOUT_MS, synthesize } from './speech'
import { speechAccess } from './speech-access'

import type { StoredVoiceKey } from './keys'
import type { CatalogProvider, VoiceModel } from './model-catalog'
import type { VoiceRouteDeps } from './routes'
import type { SpeechChoice } from './speech-voices'
import type { OwnedBot } from '@/mexerica/bot-storage/access'

const SPEECH_AUDIO_TYPES = new Set([
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/flac',
])

type Refusal = (stored: StoredVoiceKey) => (error: unknown) => Promise<never>
type SpeechOutput = Awaited<ReturnType<typeof synthesize>>

export function speechOperation(
  deps: VoiceRouteDeps,
  catalogEntry: (provider: unknown, model: unknown) => VoiceModel | undefined,
  markIfRefused: Refusal,
) {
  const { workingKey, quota } = speechAccess(deps)
  const dictationKeys = deps.dictationKeys ?? mongoTranscriptionKeyStore()
  const speechKey = async <Provider extends CatalogProvider>(userId: string, provider: Provider) =>
    provider === 'deepgram'
      ? { ...(await reserveWorkingKey(dictationKeys, userId, provider)), provider }
      : workingKey(userId, provider)

  const run = async (
    stored: StoredVoiceKey & { provider: CatalogProvider },
    text: string,
    choice: SpeechChoice,
    signal: AbortSignal,
    options?: { limit?: number; bot?: OwnedBot; reserve?: () => Promise<void>; catalog?: true },
  ): Promise<SpeechOutput> => {
    const outcome = { accepted: false }
    let audio: SpeechOutput | undefined
    const { provider, userId } = stored
    const key = deps.sealer.open(stored.secret)
    const requestId = randomUUID()
    const upstream = meteredVoiceUpstream(deps.upstream, () => {
      outcome.accepted = true
    })
    const checkKey = async () => {
      if (options?.catalog && !catalogEntry(provider, choice.model)) throw modelChoiceInvalid()
      if ((await speechKey(userId, provider)).revision !== stored.revision)
        throw new AppError(409, 'voice_key_missing', 'The voice key changed; try again')
      if (await deps.deletionPending(userId))
        throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
      signal.throwIfAborted()
    }

    await options?.reserve?.()
    await checkKey()
    const at = deps.now()

    try {
      const limit = options?.limit ?? SPEECH_MAX_AUDIO_BYTES
      const adapter = options?.catalog
        ? catalogVoiceAdapter(deps.voiceModelAdapters, provider)?.tts
        : undefined
      const callProvider = async () => {
        const { model, voice } = choice

        if (adapter && model && adapter.models.some((option) => option.model === model)) {
          const result = await adapter.synthesize({
            key,
            model,
            voice,
            text,
            upstream,
            signal: AbortSignal.any([signal, AbortSignal.timeout(SPEECH_TIMEOUT_MS)]),
          })

          return boundedSpeech(result, limit)
        }
        if (!voiceProvider(provider)) throw modelChoiceInvalid()

        return synthesize(provider, key, text, upstream, signal, limit, choice, options?.catalog)
      }

      audio = await callProvider().catch(async (error: unknown) => {
        if (provider !== 'deepgram') return markIfRefused(stored)(error)
        if ((error as { code?: unknown }).code === 'voice_key_invalid')
          await dictationKeys.mark(userId, provider, stored.revision, 'invalid', deps.now())
        throw error
      })

      try {
        await checkKey()
      } catch (error) {
        if (audio.body instanceof ReadableStream) await audio.body.cancel().catch(() => null)
        throw error
      }

      return audio
    } finally {
      if (outcome.accepted)
        void deps.meterVoice?.({
          requestId,
          service: 'voice-speech',
          provider,
          model: choice.model,
          payerUserId: userId,
          ...(options?.bot ? { teamId: options.bot.teamId, botId: options.bot.botId } : {}),
          units: { chars: text.length, ...audio?.usage },
          ok: Boolean(audio),
          at,
        })
    }
  }

  return { workingKey, speechKey, quota, run }
}

async function boundedSpeech(
  { body, type }: { body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>; type: string },
  limit: number,
): Promise<SpeechOutput> {
  if (!SPEECH_AUDIO_TYPES.has(type)) {
    if (body instanceof ReadableStream) await body.cancel().catch(() => null)
    throw new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')
  }
  if (body instanceof Uint8Array) {
    if (!body.byteLength)
      throw new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')
    if (body.byteLength > limit)
      throw new AppError(502, 'voice_audio_too_large', 'The audio for this text was too large')

    return { body, type }
  }

  return { body: cappedSpeech(body, limit), type }
}
