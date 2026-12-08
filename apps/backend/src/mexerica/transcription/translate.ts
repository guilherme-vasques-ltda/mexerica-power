// Translation as a service for the bot's tools (MEP-191 T7; the tools come with T8). The person's
// own provider key pays first; without it, the operator's, within the person's monthly characters.
// Nothing translated is kept here: only who, which month and how many characters.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { decryptLinearSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { meterTranslation } from '@/mexerica/metering/sources'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import { transcriptionJobs } from './jobs'
import { mongoTranscriptionKeyStore } from './key-store'
import { TRANSCRIPTION_KEY_PROVIDER } from './keys'
import {
  createTranslation,
  readTranslation,
  refusedByProvider,
  translationRequest,
} from './mamute-translations'
import { reserveChars, settleChars } from './translation-usage'

import type {
  TranslatedText,
  TranslationInput,
  TranslationRequest,
  TranslationState,
} from './mamute-translations'
import type { CharHold } from './translation-usage'
import type { TranscriptionPayment } from './types'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { ProviderUse, UsageContext } from '@/mexerica/metering/sources'
import type { Upstream } from '@/mexerica/voice/keys'

export type TranslationErrorCode =
  | 'translation_off'
  | 'translation_request_invalid'
  | 'translation_too_long'
  | 'translation_quota_exceeded'
  | 'translation_key_invalid'
  | 'translation_no_balance'
  | 'translation_provider_unreachable'
  | 'translation_failed'
  | 'translation_timeout'
  | 'translation_result_too_large'
  | 'account_deletion_pending'

export type TranslateResult =
  | {
      ok: true
      payment: TranscriptionPayment
      translations: { language: string; content: string }[]
      characters: number | null
      billedCharacters: number | null
      expiresAt: string | null
    }
  | { ok: false; code: TranslationErrorCode }

export type TranslateDeps = {
  settings: () => MexericaTranscriptionSettings
  /** The person's own provider key, opened; null when they saved none. */
  ownerKey(userId: string): Promise<string | null>
  deletionPending(userId: string): Promise<boolean>
  /** Whether a transcript the operator's key made was this person's: all share one account. */
  ownsTranscript?(userId: string, transcriptId: string): Promise<boolean>
  /** Keeps the call in the usage record; it never throws. */
  meter?: (use: ProviderUse) => Promise<void>
  upstream?: Upstream
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
}

/** How long a translation is awaited: the provider may take minutes to start its GPUs. */
const WAIT_MS = 8 * 60_000
const FIRST_POLL_MS = 2_000
const MAX_POLL_MS = 15_000

const defaultDeps = (): TranslateDeps => ({
  settings: () => config.mexericaTranscription,
  ownerKey: async (userId) => {
    const stored = await mongoTranscriptionKeyStore().get(userId, TRANSCRIPTION_KEY_PROVIDER)

    return stored ? decryptLinearSecret(stored.secret) : null
  },
  deletionPending: accountDeletionRequested,
  meter: meterTranslation,
})

const ownsTranscript = async (userId: string, transcriptId: string) =>
  (await transcriptionJobs().countDocuments({ ownerId: userId, transcriptId }, { limit: 1 })) === 1

const KNOWN = new Set<string>([
  'translation_request_invalid',
  'translation_too_long',
  'translation_key_invalid',
  'translation_no_balance',
  'translation_provider_unreachable',
])

const fail = (code: TranslationErrorCode): TranslateResult => ({ ok: false, code })
const codeOf = (error: unknown): TranslationErrorCode => {
  if (error instanceof AppError && KNOWN.has(error.code)) return error.code as TranslationErrorCode
  if (error instanceof AppError) return 'translation_provider_unreachable'
  throw error
}

/** Reads the translation again with a growing pause until it ends or the wait runs out. */
async function untilEnded(
  first: TranslationState,
  read: (id: string) => Promise<TranslationState>,
  deps: TranslateDeps,
): Promise<TranslationState> {
  const now = deps.now ?? (() => new Date())
  const sleep = deps.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)))
  const deadline = now().getTime() + WAIT_MS
  let state = first
  let pause = FIRST_POLL_MS

  while (state.status === 'pending' && now().getTime() + pause <= deadline) {
    await sleep(pause)
    state = await read(state.id)
    pause = Math.min(pause * 2, MAX_POLL_MS)
  }

  return state
}

const complete = (texts: TranslatedText[]): texts is { language: string; content: string }[] =>
  texts.every((text) => text.content !== null)

/** How a translation ended for billing: what the provider confirmed it billed, or not known. */
type End = { chars: number | null; unknown: boolean }

/**
 * What the provider ended with, as the service's answer. `end.chars` is set only when it ended done
 * and said what it billed. Any end it did not confirm after the request was sent, except a refusal
 * of the request itself, is marked unknown; both give the whole hold back.
 */
async function run(
  key: string,
  request: TranslationRequest,
  payment: TranscriptionPayment,
  settings: MexericaTranscriptionSettings,
  deps: TranslateDeps,
  end: End,
): Promise<TranslateResult> {
  const read = (id: string) => readTranslation(settings.apiUrl, key, id, deps.upstream)
  let first: TranslationState

  try {
    first = await createTranslation(settings.apiUrl, key, request, deps.upstream)
  } catch (error) {
    end.unknown = !refusedByProvider(error)
    throw error
  }
  end.unknown = true
  const state = await untilEnded(first, read, deps)

  if (state.status === 'pending') return fail('translation_timeout')
  if (state.status === 'failed') {
    end.unknown = false

    return fail(
      state.reason === 'insufficient_balance' ? 'translation_no_balance' : 'translation_failed',
    )
  }
  if (state.billedCharacters === null) return fail('translation_provider_unreachable')
  end.unknown = false
  end.chars = state.billedCharacters
  if (!complete(state.translations)) return fail('translation_result_too_large')
  const { translations, characters, billedCharacters, expiresAt } = state

  return { ok: true, payment, translations, characters, billedCharacters, expiresAt }
}

/**
 * Translates `text`, `vtt` or a provider transcript for `userId` and returns the texts or an error
 * code. A hold taken is always ended: by what was billed when the provider says so, or given back.
 * An end the provider never confirmed is logged for the operator, who absorbs what it may cost.
 */
export async function translate(
  input: TranslationInput & { userId: string },
  deps: TranslateDeps = defaultDeps(),
  context?: UsageContext,
): Promise<TranslateResult> {
  const settings = deps.settings()
  const now = deps.now ?? (() => new Date())
  const translation = settings.enabled ? settings.translation : undefined

  if (!translation) return fail('translation_off')
  let request: TranslationRequest

  try {
    request = translationRequest(input, translation.maxChars)
  } catch (error) {
    return fail(codeOf(error))
  }
  if (await deps.deletionPending(input.userId)) return fail('account_deletion_pending')
  const own = await deps.ownerKey(input.userId)
  const key = own ?? settings.managedKey

  if (!key) return fail('translation_off')
  if (
    !own &&
    input.transcriptId !== undefined &&
    !(await (deps.ownsTranscript ?? ownsTranscript)(input.userId, input.transcriptId))
  ) {
    return fail('translation_request_invalid')
  }
  let hold: CharHold | null = null

  if (!own) {
    const reserved = await reserveChars(input.userId, request.maxBilled, translation, now())

    if (!reserved.held) {
      return fail(
        reserved.reason === 'deleted' ? 'account_deletion_pending' : 'translation_quota_exceeded',
      )
    }
    hold = reserved.held
  }
  const end: End = { chars: null, unknown: false }

  try {
    return await run(key, request, own ? 'personal' : 'managed', settings, deps, end)
  } catch (error) {
    return fail(codeOf(error))
  } finally {
    if (hold && end.unknown) {
      logEvent('warn', 'mexerica.translation.unknown_outcome', { heldChars: request.maxBilled })
    }
    if (hold) await settleChars(hold, end.chars, translation, now())
    await deps.meter?.({
      requestId: hold?.id ?? randomUUID(),
      payerUserId: input.userId,
      keySource: own ? 'own' : 'ours',
      units: { chars: end.chars ?? 0 },
      ok: end.chars !== null,
      at: now(),
      context,
    })
  }
}
