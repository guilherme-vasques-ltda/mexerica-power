import type { VoiceRouteDeps } from './routes'
import type { StoredVoiceKey } from './keys'

/** Keys kept in memory and a sealer that only marks the text, for route tests. */
export function memoryDeps(overrides: Partial<VoiceRouteDeps> = {}): VoiceRouteDeps & {
  keys: Map<string, StoredVoiceKey>
} {
  const keys = new Map<string, StoredVoiceKey>()
  const counts = new Map<string, number>()
  const id = (userId: string, provider: string) => `${userId}:${provider}`

  return {
    keys,
    store: {
      list: (userId) =>
        Promise.resolve([...keys.values()].filter((entry) => entry.userId === userId)),
      get: (userId, provider) => Promise.resolve(keys.get(id(userId, provider)) ?? null),
      put: (entry) => {
        keys.set(id(entry.userId, entry.provider), entry)

        return Promise.resolve()
      },
      mark: (userId, provider, revision, status, at) => {
        const entry = keys.get(id(userId, provider))

        if (entry?.revision !== revision) return Promise.resolve(false)
        keys.set(id(userId, provider), { ...entry, status, checkedAt: at })

        return Promise.resolve(true)
      },
      remove: (userId, provider) => Promise.resolve(keys.delete(id(userId, provider))),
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
    openPreviewSocket: () => {
      throw new Error('no socket in tests')
    },
    now: () => new Date('2026-12-05T12:00:00Z'),
    consented: () => Promise.resolve(true),
    deletionPending: () => Promise.resolve(false),
    removeAll: () => Promise.resolve(),
    ...overrides,
  }
}
