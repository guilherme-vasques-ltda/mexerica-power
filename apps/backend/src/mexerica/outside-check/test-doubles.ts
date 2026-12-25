import { createOutsideCheck } from './check'

import type { StoredVoiceKey } from '@/mexerica/voice/keys'
import type { CheckDeps, CheckLog } from './check'
import type { CheckProvider } from './providers'
import type { CheckChoice } from './store'

export const OWNER = 'a'.repeat(24)
export const GOOGLE_KEY = 'google-test-key'
export const OPENAI_KEY = 'openai-test-key'

export type Sent = { url: string; body: string; headers: Record<string, string> }
type Reply = () => Response | Promise<Response>

export const geminiSays =
  (noul: number): Reply =>
  () =>
    Response.json({ answers: { order: { type: 'noul', noul } } })

export const solSays =
  (order: boolean): Reply =>
  () =>
    Response.json({
      status: 'completed',
      output: [
        { type: 'reasoning' },
        { type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ order }) }] },
      ],
    })

const stored = (provider: CheckProvider, text: string): StoredVoiceKey => ({
  userId: OWNER,
  provider,
  secret: text as unknown as StoredVoiceKey['secret'],
  revision: `${provider}-1`,
  last4: 'test',
  status: 'ok',
  checkedAt: new Date(0),
  updatedAt: new Date(0),
})

/** The check with everything in memory: what was sent, logged and kept can be read back. */
export function fakeCheck(
  options: {
    enabled?: boolean
    server?: boolean
    google?: Reply | null
    openai?: Reply | null
    readsPerDay?: number
    now?: () => Date
  } = {},
) {
  const sent: Sent[] = []
  const logs: CheckLog[] = []
  const used = new Map<string, number>()
  const choices = new Map<string, CheckChoice>([
    [OWNER, { enabled: options.enabled ?? true, problems: {} }],
  ])
  const choiceOf = (userId: string) => choices.get(userId) ?? { enabled: false, problems: {} }
  const keys = new Map<string, StoredVoiceKey>()

  if (options.google !== null) keys.set('google', stored('google', GOOGLE_KEY))
  if (options.openai !== null) keys.set('openai', stored('openai', OPENAI_KEY))
  const deps: CheckDeps = {
    settings: () => ({
      enabled: options.server ?? true,
      readsPerDay: options.readsPerDay ?? 100,
      doubtsPerDay: 100,
    }),
    choices: {
      read: (userId) => Promise.resolve(choiceOf(userId)),
      setEnabled(userId, enabled) {
        choices.set(userId, { ...choiceOf(userId), enabled })

        return Promise.resolve()
      },
      turnOff(userId) {
        if (choiceOf(userId).enabled) choices.set(userId, { ...choiceOf(userId), enabled: false })

        return Promise.resolve()
      },
      setProblem(userId, provider, problem) {
        const { [provider]: _old, ...others } = choiceOf(userId).problems

        choices.set(userId, {
          ...choiceOf(userId),
          problems: problem ? { ...others, [provider]: problem } : others,
        })

        return Promise.resolve()
      },
    },
    keys: {
      get: (userId, provider) =>
        Promise.resolve(userId === OWNER ? (keys.get(provider) ?? null) : null),
      reserve(bucket, limit) {
        const count = (used.get(bucket) ?? 0) + 1

        used.set(bucket, count)

        return Promise.resolve(count <= limit)
      },
    },
    open: (secret) => secret as unknown as string,
    deletionPending: () => Promise.resolve(false),
    async send(url, init) {
      sent.push({
        url,
        body: init.body as string,
        headers: init.headers as Record<string, string>,
      })
      const google = url.startsWith('https://generativelanguage.googleapis.com/')

      const aborted = new Promise<never>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })

      return Promise.race([
        ((google ? options.google : options.openai) ?? geminiSays(0))(),
        aborted,
      ])
    },
    log: (entry) => logs.push(entry),
    now: options.now ?? (() => new Date()),
  }

  return {
    ...createOutsideCheck(deps),
    sent,
    logs,
    choices,
    keys,
    store: deps.choices,
    keyStore: deps.keys,
  }
}
