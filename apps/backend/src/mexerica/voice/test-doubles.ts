import { AUDIO_CHOICE_OFF } from './audio-tools/choice'
import { VOICE_IMPLEMENTED, VOICE_PROVIDERS } from './capabilities'

import { bergaDriveLive } from './relay/berga-drive'

import type { BergaDrive, BergaDriveStore } from './relay/berga-drive'
import type { AudioToolsChoice } from './audio-tools/choice'

import type { OpenProviderSocket } from './provider-socket'
import type { VoiceRouteDeps } from './routes'
import type { StagedKeyStore, StoredVoiceKey } from './keys'
import type { SpeechChoice } from './speech-voices'

/** This build's offer with the read-aloud code kept off turned back on, for its own tests. */
export const READ_ALOUD_KEPT: typeof VOICE_IMPLEMENTED = {
  ...VOICE_IMPLEMENTED,
  tts: VOICE_PROVIDERS.filter((provider) => provider !== 'meta'),
  speechVoices: VOICE_PROVIDERS.filter((provider) => provider !== 'meta'),
}

/** Keys kept in memory and a sealer that only marks the text, for route tests. */
export function memoryDeps(
  overrides: Partial<Omit<VoiceRouteDeps, 'store' | 'choices' | 'bots' | 'audioTools'>> = {},
): VoiceRouteDeps & {
  keys: Map<string, StoredVoiceKey>
  staged: Map<string, StoredVoiceKey>
  chosen: Map<string, Record<string, SpeechChoice>>
  botVoices: Map<string, { teamId: string; userId: string; choice: unknown }>
  audioChoices: Map<string, AudioToolsChoice>
  store: StagedKeyStore
} {
  const audioChoices = new Map<string, AudioToolsChoice>()
  const botVoices = new Map<string, { teamId: string; userId: string; choice: unknown }>()
  const keys = new Map<string, StoredVoiceKey>()
  const staged = new Map<string, StoredVoiceKey>()
  const counts = new Map<string, number>()
  const chosen = new Map<string, Record<string, SpeechChoice>>()
  const id = (userId: string, provider: string) => `${userId}:${provider}`

  return {
    keys,
    staged,
    chosen,
    botVoices,
    audioChoices,
    audioTools: {
      read: (userId, service) =>
        Promise.resolve(audioChoices.get(`${userId}:${service}`) ?? AUDIO_CHOICE_OFF),
      save: (userId, service, choice) => {
        audioChoices.set(`${userId}:${service}`, choice)

        return Promise.resolve()
      },
    },
    botStorage: () => true,
    bots: {
      saved: (botIds) =>
        Promise.resolve(
          new Map(
            botIds.flatMap((botId) => {
              const saved = botVoices.get(botId)

              return saved ? [[botId, saved.choice] as const] : []
            }),
          ),
        ),
      save: ({ botId, teamId, userId }, choice) => {
        botVoices.set(botId, { teamId, userId, choice })

        return Promise.resolve()
      },
    },
    ownedBot: () => Promise.resolve(null),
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
    openProviderSocket: () => {
      throw new Error('no socket in tests')
    },
    now: () => new Date('2026-12-05T12:00:00Z'),
    consented: () => Promise.resolve(true),
    implemented: READ_ALOUD_KEPT,
    deletionPending: () => Promise.resolve(false),
    removeAll: () => Promise.resolve(),
    ...overrides,
  }
}

export type SentEvent = Record<string, unknown>

/**
 * A provider's live socket for route tests. It opens, or is refused while opening (a refused
 * upgrade reaches the server only as error and close), keeps what the server sends and answers each
 * message with `answers`. Gemini answers in binary frames, as Google does; GPT-Live in text ones.
 */
export function fakeLiveSocket(
  answers: (sent: SentEvent) => object[],
  opening: 'open' | 'error' | 'close' = 'open',
) {
  const opened = {
    url: '',
    headers: {} as Record<string, string>,
    sent: [] as SentEvent[],
    opens: 0,
  }
  const open: OpenProviderSocket = (url, headers) => {
    const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()
    const emit = (type: string, data?: unknown) =>
      listeners.get(type)?.forEach((listener) => listener({ data }))
    const frame = (answer: object) =>
      url.includes('generativelanguage')
        ? new TextEncoder().encode(JSON.stringify(answer)).buffer
        : JSON.stringify(answer)

    opened.url = url
    opened.headers = headers
    opened.opens += 1
    queueMicrotask(() => {
      if (opening === 'error') emit('error')
      emit(opening === 'open' ? 'open' : 'close')
    })

    return {
      addEventListener: (type, listener) =>
        listeners.set(type, [...(listeners.get(type) ?? []), listener]),
      send: (data) => {
        const sent = JSON.parse(data) as SentEvent

        opened.sent.push(sent)
        queueMicrotask(() => {
          for (const answer of answers(sent)) emit('message', frame(answer))
        })
      },
      close: () => emit('close'),
    }
  }

  return { open, opened }
}

/** GPT-Live: starts the session, says `pieces` and confirms a close, as its socket documents. */
export const gptLiveSays =
  (pieces: Uint8Array[], extra: object[] = []) =>
  (sent: SentEvent): object[] => {
    if (sent.type === 'session.close')
      return [{ type: 'session.closed', reason: 'close_requested' }]
    if (sent.type !== 'session.start') return []

    return [
      { type: 'session.started', session: { id: 'live_fixture', expires_at: 1 } },
      ...extra,
      ...pieces.map((piece) => ({
        type: 'session.output_audio.delta',
        delta: Buffer.from(piece).toString('base64'),
      })),
    ]
  }

/**
 * GPT-Live for relay tests: starts a session that expires in an hour, says back each piece of
 * microphone audio and confirms a close with the billed seconds, as its socket documents.
 */
export const gptLiveEcho = (sent: SentEvent): object[] => {
  if (sent.type === 'session.start')
    return [
      {
        type: 'session.started',
        session: { id: 'live_fixture', expires_at: Math.floor(Date.now() / 1000) + 3600 },
      },
    ]
  if (sent.type === 'session.input_audio.append')
    return [{ type: 'session.output_audio.delta', delta: sent.audio }]
  if (sent.type === 'session.close')
    return [{ type: 'session.closed', reason: 'close_requested', usage: { seconds: 3 } }]

  return []
}

/** Gemini Live: completes the setup, then says `pieces` for the turn and completes it. */
export const geminiLiveSays =
  (pieces: Uint8Array[]) =>
  (sent: SentEvent): object[] => {
    if ('setup' in sent) return [{ setupComplete: {} }]
    if (!('clientContent' in sent)) return []
    const parts = pieces.map((piece) => ({
      inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.from(piece).toString('base64') },
    }))

    return [
      { serverContent: { modelTurn: { parts } } },
      { serverContent: { generationComplete: true } },
      { serverContent: { turnComplete: true } },
    ]
  }

/** The Berga's permission kept in memory, answering as the real store: one write ties a free, live one of this team to a call. */
export function memoryBergaDrive(kept = new Map<string, BergaDrive>()): BergaDriveStore & {
  kept: Map<string, BergaDrive>
} {
  return {
    kept,
    read: (userId) => Promise.resolve(kept.get(userId) ?? null),
    give: (userId, given) => {
      kept.set(userId, given)

      return Promise.resolve()
    },
    end: (userId, callId) => {
      if (!callId || kept.get(userId)?.callId === callId) kept.delete(userId)

      return Promise.resolve()
    },
    take: (userId, call, at) => {
      const live = bergaDriveLive(kept.get(userId) ?? null, at)

      if (!live || live.teamId !== call.teamId || (live.callId && live.callId !== call.id))
        return Promise.resolve(null)
      live.callId = call.id

      return Promise.resolve(live)
    },
  }
}
