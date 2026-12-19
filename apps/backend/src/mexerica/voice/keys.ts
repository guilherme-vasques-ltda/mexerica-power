import { AppError } from '@/lib/errors'

import { VOICE_PROVIDERS } from './capabilities'

import type { VoiceProvider } from './capabilities'
import type { EncryptedSecret } from '@/lib/byos/secrets'

export type VoiceKeyStatus = 'ok' | 'invalid'

/** Every provider whose personal key this vault keeps: the voice ones and transcription's. */
export const KEY_PROVIDERS = [...VOICE_PROVIDERS, 'mamute', 'deepgram'] as const
export type KeyProvider = (typeof KEY_PROVIDERS)[number]

/** What the apps ever see of a key: never the key, only its last four characters. */
export type VoiceKeyView = {
  provider: KeyProvider
  last4: string
  status: VoiceKeyStatus
  checkedAt: string
}

export type StoredVoiceKey = {
  userId: string
  provider: KeyProvider
  secret: EncryptedSecret
  /** Made anew on each save and kept when the key rotation re-seals the secret. */
  revision: string
  last4: string
  status: VoiceKeyStatus
  checkedAt: Date
  updatedAt: Date
}

export type VoiceKeyStore = {
  list(userId: string): Promise<StoredVoiceKey[]>
  get(userId: string, provider: KeyProvider): Promise<StoredVoiceKey | null>
  put(entry: StoredVoiceKey): Promise<void>
  /** Records a check of the key that was read; false when it was replaced or removed meanwhile. */
  /** Records a check of the saved key `revision`; false when another key was saved since. */
  mark(
    userId: string,
    provider: KeyProvider,
    revision: string,
    status: VoiceKeyStatus,
    at: Date,
  ): Promise<boolean>
  remove(userId: string, provider: KeyProvider): Promise<boolean>
  /** One more use of a per-person budget in the current window; false once it is spent. */
  reserve(bucket: string, limit: number, windowMs: number): Promise<boolean>
}

/**
 * A vault where a new key waits, unreadable, until it is confirmed: the key it replaces stays the
 * saved one meanwhile, and a candidate never confirmed is dropped by the database on its own.
 */
export type StagedKeyStore = VoiceKeyStore & {
  stage(entry: StoredVoiceKey, expiresAt: Date): Promise<void>
  /** Makes the candidate \`revision\` the saved key; false when it was removed meanwhile. */
  confirm(userId: string, provider: KeyProvider, revision: string): Promise<boolean>
}

export type VoiceKeySealer = {
  seal(plaintext: string): EncryptedSecret
  open(envelope: EncryptedSecret): string
}

/** Whether this server can seal a key now; without its key, voice keys are not offered at all. */
export function canSeal(sealer: VoiceKeySealer): boolean {
  try {
    sealer.seal('voice-key-probe')

    return true
  } catch {
    return false
  }
}

export const voiceProvider = (value: string): value is VoiceProvider =>
  VOICE_PROVIDERS.some((provider) => provider === value)

const KEY_SHAPE = /^[\x21-\x7e]{20,400}$/u

/** A key as typed: trimmed, printable ASCII, no spaces inside. Anything else is refused. */
export function voiceKeyText(value: unknown): string {
  const key = typeof value === 'string' ? value.trim() : ''

  if (!KEY_SHAPE.test(key)) {
    throw new AppError(422, 'voice_key_malformed', 'This does not look like an API key')
  }

  return key
}

export const voiceKeyView = (entry: StoredVoiceKey): VoiceKeyView => ({
  provider: entry.provider,
  last4: entry.last4,
  status: entry.status,
  checkedAt: entry.checkedAt.toISOString(),
})

/** Where each provider is asked whether a key works: a read of the account's models. */
const CHECKS: Record<
  VoiceProvider,
  (key: string) => { url: string; headers: Record<string, string> }
> = {
  openai: (key) => ({
    url: 'https://api.openai.com/v1/models',
    headers: { Authorization: `Bearer ${key}` },
  }),
  google: (key) => ({
    url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
    headers: { 'x-goog-api-key': key },
  }),
  xai: (key) => ({
    url: 'https://api.x.ai/v1/models',
    headers: { Authorization: `Bearer ${key}` },
  }),
  // A read of one voice: the key must list the account's voices to read with them.
  elevenlabs: (key) => ({
    url: 'https://api.elevenlabs.io/v2/voices?page_size=1',
    headers: { 'xi-api-key': key },
  }),
  meta: (key) => ({
    url: 'https://api.meta.ai/v1/models',
    headers: { Authorization: `Bearer ${key}` },
  }),
}

export const VOICE_PROVIDER_HOSTS = Object.values(CHECKS).map(
  (check) => new URL(check('x').url).host,
)

/** How the server reaches a provider: `fetch`, or a stand-in in tests. */
export type Upstream = (input: string, init: RequestInit) => Promise<Response>

/**
 * Asks the provider whether the key works. Only the outcome comes back: the provider's own
 * answer may echo the key, so it is never read, logged or passed on.
 */
export async function checkVoiceKey(
  provider: VoiceProvider,
  key: string,
  upstream: Upstream = fetch,
): Promise<VoiceKeyStatus> {
  const { url, headers } = CHECKS[provider](key)
  let status: number

  try {
    const response = await upstream(url, {
      headers: { Accept: 'application/json', ...headers },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })

    status = response.status
    await response.body?.cancel().catch(() => undefined)
  } catch {
    throw new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')
  }
  if (status === 429) {
    throw new AppError(429, 'voice_provider_limited', 'The voice provider is limiting requests')
  }
  if (status >= 200 && status < 300) return 'ok'
  // An OpenAI key limited to audio is real but may not list models: it signed in, so it is kept.
  if (provider === 'openai' && status === 403) return 'ok'
  if (status === 400 || status === 401 || status === 403) return 'invalid'
  throw new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')
}
