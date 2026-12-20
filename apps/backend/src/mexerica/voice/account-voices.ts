import { AppError } from '@/lib/errors'

import type { VoiceProvider } from './capabilities'
import type { Upstream, VoiceKeySealer, VoiceKeyStore } from './keys'

/** A voice the person already has in their account at the provider: its id and its name. */
export type AccountVoice = { id: string; name: string }

/** Providers whose voices are the ones in the person's own account, not a fixed list. */
export const ACCOUNT_VOICE_PROVIDERS: readonly VoiceProvider[] = ['elevenlabs']

/** How an account voice id looks; anything else never reaches the provider's address. */
export const ACCOUNT_VOICE_ID = /^[A-Za-z0-9]{8,64}$/u

/** The voices one list shows: the first page the provider gives, at its largest. */
export const ACCOUNT_VOICES_MAX = 100

/** Voice lists one person may ask for per hour; each one is a free call to the provider. */
export const ACCOUNT_VOICE_LISTS_PER_HOUR = 120

const LIST_MAX_BYTES = 1024 * 1024
const NAME_MAX = 80
const HOUR_MS = 60 * 60 * 1000
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/gu

const unreachable = () =>
  new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')

/** A name as people read it: plain, short, and the id when the provider sent none. */
const nameOf = (value: unknown, id: string) => {
  const name = typeof value === 'string' ? value.replace(CONTROL, '').trim() : ''

  return name ? name.slice(0, NAME_MAX) : id
}

/**
 * The voices already in the person's ElevenLabs account, read with their key. Nothing is created
 * or cloned; the provider's own error text is never read or passed on.
 */
export async function elevenLabsVoices(key: string, upstream: Upstream): Promise<AccountVoice[]> {
  let response: Response

  try {
    response = await upstream(
      `https://api.elevenlabs.io/v2/voices?page_size=${ACCOUNT_VOICES_MAX}`,
      {
        headers: { Accept: 'application/json', 'xi-api-key': key },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      },
    )
  } catch {
    throw unreachable()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    if (response.status === 401 || response.status === 403)
      throw new AppError(409, 'voice_key_invalid', 'The saved key stopped working')
    if (response.status === 429)
      throw new AppError(429, 'voice_provider_limited', 'The voice provider is limiting requests')
    throw unreachable()
  }
  const text = await response.text().catch(() => {
    throw unreachable()
  })

  if (text.length > LIST_MAX_BYTES) throw unreachable()
  let voices: unknown

  try {
    voices = (JSON.parse(text) as { voices?: unknown }).voices
  } catch {
    throw unreachable()
  }
  if (!Array.isArray(voices)) throw unreachable()

  return voices
    .map((voice) => voice as { voice_id?: unknown; name?: unknown })
    .filter(
      (voice): voice is { voice_id: string; name?: unknown } =>
        typeof voice.voice_id === 'string' && ACCOUNT_VOICE_ID.test(voice.voice_id),
    )
    .slice(0, ACCOUNT_VOICES_MAX)
    .map((voice) => ({ id: voice.voice_id, name: nameOf(voice.name, voice.voice_id) }))
}

export type AccountVoices = (userId: string, provider: VoiceProvider) => Promise<AccountVoice[]>

/**
 * Lists the voices of the person's own saved key for a provider. A key the provider refuses is
 * marked as stopped working, as reading with it would.
 */
export function accountVoicesFor(deps: {
  store: VoiceKeyStore
  sealer: VoiceKeySealer
  upstream: Upstream
  now: () => Date
}): AccountVoices {
  return async (userId, provider) => {
    if (!ACCOUNT_VOICE_PROVIDERS.includes(provider)) return []
    const stored = await deps.store.get(userId, provider)

    if (stored?.status !== 'ok')
      throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')
    if (!(await deps.store.reserve(`voice-list:${userId}`, ACCOUNT_VOICE_LISTS_PER_HOUR, HOUR_MS)))
      throw new AppError(429, 'voice_provider_limited', 'Too many voice lists; try again later')
    try {
      return await elevenLabsVoices(deps.sealer.open(stored.secret), deps.upstream)
    } catch (error) {
      if ((error as { code?: unknown }).code === 'voice_key_invalid')
        await deps.store.mark(userId, provider, stored.revision, 'invalid', deps.now())
      throw error
    }
  }
}
