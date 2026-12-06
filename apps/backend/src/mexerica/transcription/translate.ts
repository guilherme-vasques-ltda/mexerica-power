// Translation as a service for the bot's tools (MEP-191 T7; the tools come with T8). The person's
// own provider key pays first; without it, the operator's, within the person's monthly characters.
// Nothing translated is kept here: only who, which month and how many characters.
import { config } from '@/config'
import { decryptLinearSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import { mongoTranscriptionKeyStore } from './key-store'
import { TRANSCRIPTION_KEY_PROVIDER } from './keys'
import { createTranslation, readTranslation, translationRequest } from './mamute-translations'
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
})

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

/** What the provider ended with, as the service's answer, and what it billed. */
async function run(
  key: string,
  request: TranslationRequest,
  payment: TranscriptionPayment,
  settings: MexericaTranscriptionSettings,
  deps: TranslateDeps,
): Promise<{ result: TranslateResult; billed: number | null }> {
  const read = (id: string) => readTranslation(settings.apiUrl, key, id, deps.upstream)
  const first = await createTranslation(settings.apiUrl, key, request, deps.upstream)
  const state = await untilEnded(first, read, deps)

  if (state.status === 'pending') return { result: fail('translation_timeout'), billed: null }
  if (state.status === 'failed') {
    const code =
      state.reason === 'insufficient_balance' ? 'translation_no_balance' : 'translation_failed'

    return { result: fail(code), billed: null }
  }
  const billed = state.billedCharacters ?? request.maxBilled

  if (!complete(state.translations)) {
    return { result: fail('translation_result_too_large'), billed }
  }
  const { translations, characters, billedCharacters, expiresAt } = state

  return {
    result: { ok: true, payment, translations, characters, billedCharacters, expiresAt },
    billed,
  }
}

/**
 * Translates `text`, `vtt` or a provider transcript for `userId` and returns the texts or an error
 * code. A hold taken is always ended: by what was billed, or given back when nothing was.
 */
export async function translate(
  input: TranslationInput & { userId: string },
  deps: TranslateDeps = defaultDeps(),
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
  let billed: number | null = null

  try {
    const ended = await run(key, request, own ? 'personal' : 'managed', settings, deps)

    billed = ended.billed

    return ended.result
  } catch (error) {
    return fail(codeOf(error))
  } finally {
    if (hold) await settleChars(hold, billed, translation, now())
  }
}
