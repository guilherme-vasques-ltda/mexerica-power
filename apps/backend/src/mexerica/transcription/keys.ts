import { AppError } from '@/lib/errors'

import type { Upstream, VoiceKeyStatus } from '@/mexerica/voice/keys'

/** The vault's name for a person's own transcription key; the same vault as the voice keys. */
export const TRANSCRIPTION_KEY_PROVIDER = 'mamute' as const

const KEY_SHAPE = /^[\x21-\x7e]{20,400}$/u

/** A key as typed: trimmed, printable ASCII, no spaces inside. Anything else is refused. */
export function transcriptionKeyText(value: unknown): string {
  const key = typeof value === 'string' ? value.trim() : ''

  if (!KEY_SHAPE.test(key)) {
    throw new AppError(422, 'transcription_key_malformed', 'This does not look like an API key')
  }

  return key
}

/**
 * Asks the provider whether the key works, by reading the account's transcription balance. Only
 * the outcome comes back: the answer is never read, logged or passed on.
 */
export async function checkTranscriptionKey(
  apiUrl: string,
  key: string,
  upstream: Upstream = fetch,
): Promise<VoiceKeyStatus> {
  let status: number

  try {
    const response = await upstream(`${apiUrl}/v1/transcripts/balance`, {
      headers: { Accept: 'application/json', Authorization: key },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })

    status = response.status
    await response.body?.cancel().catch(() => undefined)
  } catch {
    throw new AppError(
      502,
      'transcription_provider_unreachable',
      'Could not reach the transcription provider',
    )
  }
  if (status === 429) {
    throw new AppError(
      429,
      'transcription_provider_limited',
      'The transcription provider is limiting requests',
    )
  }
  if (status >= 200 && status < 300) return 'ok'
  if (status === 401 || status === 403) return 'invalid'

  throw new AppError(
    502,
    'transcription_provider_unreachable',
    'Could not reach the transcription provider',
  )
}
