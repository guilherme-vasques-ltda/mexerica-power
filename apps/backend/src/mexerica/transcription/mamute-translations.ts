// The provider's translation API (MEP-191 T7), on the transcription client's transport: the same
// key header, timeout, response size bound and error handling, with the codes named for
// translation. Only the inline text of a result is read; its download link is never followed.
import { AppError } from '@/lib/errors'

import { call } from './mamute'

import type { Upstream } from '@/mexerica/voice/keys'

export type TranslationInput = {
  text?: string
  vtt?: string
  transcriptId?: string
  source?: string
  targets: readonly string[]
}

/** A checked request: what is sent, and the most it can bill (source characters × targets). */
export type TranslationRequest = { body: Record<string, unknown>; maxBilled: number }

export type TranslatedText = { language: string; content: string | null }

export type TranslationState =
  | { status: 'pending'; id: string }
  | {
      status: 'done'
      id: string
      translations: TranslatedText[]
      characters: number | null
      billedCharacters: number | null
      expiresAt: string | null
    }
  | { status: 'failed'; id: string; reason: 'insufficient_balance' | 'provider' }

export const MAX_TARGETS = 10
const TRANSLATION_ID = /^[A-Za-z0-9-]{1,64}$/
const ISO_639_1 = /^[a-z]{2}$/i
const FLORES_200 = /^[a-z]{3}_[A-Z][a-z]{3}$/
const PENDING = new Set(['queued', 'processing'])
const FAILED = new Set(['error', 'failed'])

const invalid = (message: string) => new AppError(400, 'translation_request_invalid', message)
const unavailable = () =>
  new AppError(502, 'translation_provider_unreachable', 'Could not reach the translation provider')

/** An ISO 639-1 code (`pt-BR` read as `pt`) or a FLORES-200 code; null for anything else. */
export function translationLanguage(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const code = value.trim()

  if (/^pt[-_]br$/i.test(code)) return 'pt'
  if (ISO_639_1.test(code)) return code.toLowerCase()

  return FLORES_200.test(code) ? code : null
}

/**
 * Exactly one of `text`, `vtt` or `transcriptId`; a source for text and WebVTT; one to ten targets,
 * none the source. A transcript's length is unknown until billed, so it may bill up to `maxChars`.
 */
export function translationRequest(input: TranslationInput, maxChars: number): TranslationRequest {
  const given = (['text', 'vtt', 'transcriptId'] as const).filter(
    (field) => input[field] !== undefined,
  )

  if (given.length !== 1) throw invalid('Send exactly one of text, vtt or transcriptId')
  const field = given[0]!
  const value = input[field]

  if (typeof value !== 'string' || value.trim() === '') throw invalid(`${field} is empty`)
  const targets = [...new Set(input.targets.map(translationLanguage))]

  if (targets.length === 0 || targets.length > MAX_TARGETS || targets.includes(null)) {
    throw invalid(`Send one to ${String(MAX_TARGETS)} known target languages`)
  }
  if (field === 'transcriptId') {
    if (!TRANSLATION_ID.test(value)) throw invalid('Invalid transcript id')

    return { body: { transcriptId: value, targets }, maxBilled: maxChars * targets.length }
  }
  const source = translationLanguage(input.source)

  if (!source) throw invalid('A known source language is required')
  if (targets.includes(source)) throw invalid('A target equals the source')
  if (value.length > maxChars) {
    throw new AppError(413, 'translation_too_long', 'The text is longer than one request allows')
  }

  return { body: { [field]: value, source, targets }, maxBilled: value.length * targets.length }
}

/** The transport's codes, named for translation: the same key serves both. */
async function translationCall(
  upstream: Upstream,
  url: string,
  key: string,
  init?: { method?: string; body?: unknown },
) {
  try {
    return await call(upstream, url, key, init)
  } catch (error) {
    if (error instanceof AppError && error.code.startsWith('transcription_')) {
      throw new AppError(
        error.status,
        error.code.replace('transcription_', 'translation_'),
        error.message.replace('transcription', 'translation'),
        error.details,
      )
    }
    throw error
  }
}

const count = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null

/** One translated text per language; only `language` and the inline `content` are kept. */
function translationsOf(value: unknown): TranslatedText[] {
  if (!Array.isArray(value)) throw unavailable()

  return value.map((item: unknown) => {
    const entry = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
    const language = translationLanguage(entry.language)

    if (!language) throw unavailable()

    return { language, content: typeof entry.content === 'string' ? entry.content : null }
  })
}

/** A malformed answer, an unknown state or another translation's id is an error. */
function stateOf(data: Record<string, unknown> | null, id?: string): TranslationState {
  if (!data || typeof data.status !== 'string') throw unavailable()
  const found = data.id ?? id

  if (typeof found !== 'string' || !TRANSLATION_ID.test(found) || (id && found !== id)) {
    throw unavailable()
  }
  if (data.status === 'done') {
    return {
      status: 'done',
      id: found,
      translations: translationsOf(data.translations),
      characters: count(data.characters),
      billedCharacters: count(data.billedCharacters),
      expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : null,
    }
  }
  if (FAILED.has(data.status)) {
    const message = typeof data.error === 'string' ? data.error : ''

    return {
      status: 'failed',
      id: found,
      reason: message.startsWith('insufficient_balance') ? 'insufficient_balance' : 'provider',
    }
  }
  if (PENDING.has(data.status)) return { status: 'pending', id: found }
  throw unavailable()
}

/** Whether the provider answered and refused: a 4xx means nothing was made or will be billed. */
export const refusedByProvider = (error: unknown) => {
  const status = (error as AppError | null)?.details as { providerStatus?: number } | undefined

  return (
    error instanceof AppError &&
    typeof status?.providerStatus === 'number' &&
    status.providerStatus >= 400 &&
    status.providerStatus < 500
  )
}

/** Starts a translation; it answers at once and is read later. */
export async function createTranslation(
  apiUrl: string,
  key: string,
  request: TranslationRequest,
  upstream: Upstream = fetch,
): Promise<TranslationState> {
  const { data } = await translationCall(upstream, `${apiUrl}/v1/translations?wait=false`, key, {
    method: 'POST',
    body: request.body,
  })

  return stateOf(data)
}

export async function readTranslation(
  apiUrl: string,
  key: string,
  id: string,
  upstream: Upstream = fetch,
): Promise<TranslationState> {
  if (!TRANSLATION_ID.test(id)) throw unavailable()
  const { data } = await translationCall(upstream, `${apiUrl}/v1/translations/${id}`, key)

  return stateOf(data, id)
}

export type TranslationKeyStatus = 'ok' | 'no_balance' | 'invalid' | 'unreachable'

/**
 * Whether the key can pay for translations, by reading its translation balance. Never throws: a
 * key without translation balance still transcribes. Only the outcome leaves this function.
 */
export async function checkTranslationKey(
  apiUrl: string,
  key: string,
  upstream: Upstream = fetch,
): Promise<TranslationKeyStatus> {
  try {
    const { data } = await translationCall(upstream, `${apiUrl}/v1/translations/balance`, key)
    const available = typeof data?.availableUsd === 'number' && data.availableUsd > 0

    return available || data?.autoRecharge === true ? 'ok' : 'no_balance'
  } catch (error) {
    if (!(error instanceof AppError)) return 'unreachable'
    if (error.code === 'translation_key_invalid') return 'invalid'

    return error.code === 'translation_no_balance' ? 'no_balance' : 'unreachable'
  }
}
