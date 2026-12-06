import { VOICE_IMPLEMENTED, VOICE_PROVIDERS } from './capabilities'

import type { VoiceRouteDeps } from './routes'
import type { StagedKeyStore, StoredVoiceKey } from './keys'
import type { SpeechChoice } from './speech-voices'

/** This build's offer with the read-aloud code kept off turned back on, for its own tests. */
export const READ_ALOUD_KEPT: typeof VOICE_IMPLEMENTED = {
  ...VOICE_IMPLEMENTED,
  tts: VOICE_PROVIDERS,
  speechVoices: VOICE_PROVIDERS,
}

/** Keys kept in memory and a sealer that only marks the text, for route tests. */
export function memoryDeps(
  overrides: Partial<Omit<VoiceRouteDeps, 'store' | 'choices'>> = {},
): VoiceRouteDeps & {
  keys: Map<string, StoredVoiceKey>
  staged: Map<string, StoredVoiceKey>
  chosen: Map<string, Record<string, SpeechChoice>>
  store: StagedKeyStore
} {
  const keys = new Map<string, StoredVoiceKey>()
  const staged = new Map<string, StoredVoiceKey>()
  const counts = new Map<string, number>()
  const chosen = new Map<string, Record<string, SpeechChoice>>()
  const id = (userId: string, provider: string) => `${userId}:${provider}`

  return {
    keys,
    staged,
    chosen,
    choices: {
      saved: (userId) => Promise.resolve({ ...chosen.get(userId) }),
      save: (userId, provider, choice) => {
        chosen.set(userId, { ...chosen.get(userId), [provider]: choice })

        return Promise.resolve()
      },
    },
    store: {
      list: (userId) =>
        Promise.resolve([...keys.values()].filter((entry) => entry.userId === userId)),
      get: (userId, provider) => Promise.resolve(keys.get(id(userId, provider)) ?? null),
      put: (entry) => {
        staged.delete(id(entry.userId, entry.provider))
        keys.set(id(entry.userId, entry.provider), entry)

        return Promise.resolve()
      },
      stage: (entry) => {
        staged.set(id(entry.userId, entry.provider), entry)

        return Promise.resolve()
      },
      confirm: (userId, provider, revision) => {
        const entry = staged.get(id(userId, provider))

        if (entry?.revision !== revision) return Promise.resolve(false)
        staged.delete(id(userId, provider))
        keys.set(id(userId, provider), entry)

        return Promise.resolve(true)
      },
      mark: (userId, provider, revision, status, at) => {
        const entry = keys.get(id(userId, provider))

        if (entry?.revision !== revision) return Promise.resolve(false)
        keys.set(id(userId, provider), { ...entry, status, checkedAt: at })

        return Promise.resolve(true)
      },
      remove: (userId, provider) =>
        Promise.resolve(
          [keys.delete(id(userId, provider)), staged.delete(id(userId, provider))].some(Boolean),
        ),
      reserve: (bucket, limit) => {
        const count = (counts.get(bucket) ?? 0) + 1

        counts.set(bucket, count)

        return Promise.resolve(count <= limit)
      },
    },
    sealer: {
      seal: (plaintext) => ({
        v: 1,
        alg: 'A256GCM',
        keyId: 'test',
        iv: '',
        authTag: '',
        ciphertext: Buffer.from(plaintext).toString('base64'),
      }),
      open: (envelope) => Buffer.from(envelope.ciphertext, 'base64').toString(),
    },
    upstream: () => Promise.resolve(new Response('{}', { status: 200 })),
    now: () => new Date('2026-12-05T12:00:00Z'),
    consented: () => Promise.resolve(true),
    implemented: READ_ALOUD_KEPT,
    deletionPending: () => Promise.resolve(false),
    removeAll: () => Promise.resolve(),
    ...overrides,
  }
}
