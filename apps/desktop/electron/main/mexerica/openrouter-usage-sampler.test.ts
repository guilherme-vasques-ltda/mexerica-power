import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { saveCustomProvider } from '../local-runtime/custom-provider.ts'

import { openCodeOpenRouterSources } from './opencode-openrouter-sources.ts'

import {
  OPENROUTER_MAX_CONCURRENT,
  OPENROUTER_MAX_STALE_MS,
  OPENROUTER_SUCCESS_TTL_MS,
  createOpenRouterSampler,
} from './openrouter-usage-sampler.ts'

import type { KeyStore } from './compatible-connection.ts'
import type { OpenRouterSource } from './openrouter-usage-sampler.ts'
import type { OpenRouterReadResult } from './openrouter-usage.ts'

const start = Date.parse('2026-12-15T14:30:00Z')
const data = {
  limit: 20,
  limit_remaining: 14,
  free_model_daily_requests: { limit: 50, remaining: 40 },
}
const ok = (extra: object = {}) => ({ ok: true as const, data: { ...data, ...extra } })

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })

  return { promise, resolve }
}

function harness(
  sources: OpenRouterSource[],
  answer: (key: string) => Promise<OpenRouterReadResult> = () => Promise.resolve(ok()),
) {
  const clock = { at: start }
  const reads: string[] = []
  let notified = 0
  const state = { owner: 'u1' as string | null, sources }
  const sampler = createOpenRouterSampler({
    owner: () => state.owner,
    sources: () => Promise.resolve(state.sources),
    read: (key) => {
      reads.push(key)

      return answer(key)
    },
    notify: () => {
      notified++
    },
    now: () => clock.at,
    sampleMs: 2 ** 30,
  })

  return { sampler, clock, reads, state, notified: () => notified }
}

const source = (key: string | null, instanceId?: string): OpenRouterSource => ({
  provider: 'opencode',
  ...(instanceId ? { instanceId } : {}),
  key: () => Promise.resolve(key),
})
const engine = (key: string, instanceId: string): OpenRouterSource => ({
  provider: 'mexerica-engine',
  instanceId,
  key: () => Promise.resolve(key),
})

test('the first pass reads once and reports the figures with when they were read', async (t) => {
  const { sampler, reads, notified } = harness([source('k1')])

  t.after(sampler.stop)
  await sampler.refresh()
  assert.deepEqual(reads, ['k1'])
  assert.deepEqual(sampler.report(), {
    version: 1,
    readings: [{ provider: 'opencode', fetchedAt: new Date(start).toISOString(), data: ok().data }],
  })
  assert.equal(notified(), 1)
  // The same figures again are no news.
  await sampler.refresh()
  assert.equal(notified(), 1)
})

test('within a minute the cached answer is reused; after it, one new read', async (t) => {
  const { sampler, reads, clock } = harness([source('k1')])

  t.after(sampler.stop)
  await sampler.refresh()
  clock.at += OPENROUTER_SUCCESS_TTL_MS - 1
  await sampler.refresh()
  assert.equal(reads.length, 1)
  clock.at += 1
  await Promise.all([sampler.refresh(), sampler.refresh()])
  assert.equal(reads.length, 2)
})

test('ten passes at once ask OpenRouter once', async (t) => {
  const gate = deferred<OpenRouterReadResult>()
  const { sampler, reads } = harness([source('k1')], () => gate.promise)

  t.after(sampler.stop)
  const passes = Array.from({ length: 10 }, () => sampler.refresh())

  await new Promise((resolve) => setImmediate(resolve))
  gate.resolve(ok())
  await Promise.all(passes)
  assert.deepEqual(reads, ['k1'])
})

test('the same key through an OpenCode and a borrowing Engine profile is read once', async (t) => {
  const { sampler, reads } = harness([
    source('shared', '0f0e0d0c-0b0a-4908-8706-050403020100'),
    engine('shared', 'engine-01234567-89ab-cdef-0123-456789abcdef'),
    source('other'),
  ])

  t.after(sampler.stop)
  await sampler.refresh()
  assert.deepEqual(reads.sort(), ['other', 'shared'])
  assert.deepEqual(
    sampler.report()?.readings.map((row) => `${row.provider}:${row.instanceId ?? ''}`),
    [
      'mexerica-engine:engine-01234567-89ab-cdef-0123-456789abcdef',
      'opencode:',
      'opencode:0f0e0d0c-0b0a-4908-8706-050403020100',
    ],
  )
})

test('no key, no read and no reading', async (t) => {
  const { sampler, reads } = harness([
    source(null),
    { provider: 'opencode', key: () => Promise.reject(new Error('locked')) },
  ])

  t.after(sampler.stop)
  await sampler.refresh()
  assert.deepEqual(reads, [])
  assert.equal(sampler.report(), undefined)
})

test('a replaced key is read at once; the old one’s figures are gone', async (t) => {
  const { sampler, reads, state } = harness([source('old')], (key) =>
    Promise.resolve(ok({ limit_remaining: key === 'old' ? 1 : 2 })),
  )

  t.after(sampler.stop)
  await sampler.refresh()
  state.sources = [source('new')]
  await sampler.changed()
  assert.deepEqual(reads, ['old', 'new'])
  assert.equal(sampler.report()?.readings[0]?.data?.limit_remaining, 2)
})

test('a pass overtaken by a save reports nothing of its own', async (t) => {
  const gate = deferred<OpenRouterReadResult>()
  let first = true
  const { sampler, state } = harness([source('old')], (key) => {
    if (key === 'old' && first) {
      first = false

      return gate.promise
    }

    return Promise.resolve(ok({ limit_remaining: 7 }))
  })

  t.after(sampler.stop)
  const late = sampler.refresh()

  await new Promise((resolve) => setImmediate(resolve))
  state.sources = [source('new')]
  await sampler.changed()
  gate.resolve(ok({ limit_remaining: 1 }))
  await late
  assert.equal(sampler.report()?.readings.length, 1)
  assert.equal(sampler.report()?.readings[0]?.data?.limit_remaining, 7)
})

test('a passing failure keeps the last figures, with their own time, for five minutes', async (t) => {
  let answer: OpenRouterReadResult = ok()
  const { sampler, clock } = harness([source('k1')], () => Promise.resolve(answer))

  t.after(sampler.stop)
  await sampler.refresh()
  answer = { ok: false, reason: 'network' }
  clock.at += OPENROUTER_SUCCESS_TTL_MS
  await sampler.refresh()
  assert.equal(sampler.report()?.readings[0]?.fetchedAt, new Date(start).toISOString())
  assert.deepEqual(sampler.report()?.readings[0]?.data, data)
  clock.at = start + OPENROUTER_MAX_STALE_MS + 1
  await sampler.refresh()
  assert.deepEqual(sampler.report()?.readings, [
    { provider: 'opencode', fetchedAt: new Date(clock.at).toISOString(), error: 'network' },
  ])
})

test('a refused key drops its figures at once', async (t) => {
  let answer: OpenRouterReadResult = ok()
  const { sampler, clock } = harness([source('k1')], () => Promise.resolve(answer))

  t.after(sampler.stop)
  await sampler.refresh()
  answer = { ok: false, reason: 'unauthorized' }
  clock.at += OPENROUTER_SUCCESS_TTL_MS
  await sampler.refresh()
  assert.deepEqual(sampler.report()?.readings, [
    { provider: 'opencode', fetchedAt: new Date(clock.at).toISOString(), error: 'unauthorized' },
  ])
})

test('a 402 clears the old allowance without reporting exhaustion', async (t) => {
  let answer: OpenRouterReadResult = ok()
  const { sampler, clock } = harness([source('k1')], () => Promise.resolve(answer))

  t.after(sampler.stop)
  await sampler.refresh()
  answer = { ok: false, reason: 'unavailable', discardPrevious: true }
  clock.at += OPENROUTER_SUCCESS_TTL_MS
  await sampler.refresh()
  assert.deepEqual(sampler.report()?.readings, [
    { provider: 'opencode', fetchedAt: new Date(clock.at).toISOString(), error: 'unavailable' },
  ])
})

test('a 429 holds every read, even after a save, until OpenRouter’s wait is over', async (t) => {
  const { sampler, clock, reads } = harness([source('k1')], () =>
    Promise.resolve({ ok: false, reason: 'rate_limited', retryAfterMs: 10 * 60_000 }),
  )

  t.after(sampler.stop)
  await sampler.refresh()
  clock.at += 5 * 60_000
  await sampler.refresh()
  await sampler.changed()
  assert.equal(reads.length, 1)
  clock.at += 5 * 60_000
  await sampler.refresh()
  assert.equal(reads.length, 2)
})

test('a new UTC day drops yesterday’s daily figures', async (t) => {
  let answer: OpenRouterReadResult = ok({ limit_reset: 'monthly' })
  const { sampler, clock } = harness([source('k1')], () => Promise.resolve(answer))

  t.after(sampler.stop)
  clock.at = Date.parse('2026-12-15T23:58:00Z')
  await sampler.refresh()
  answer = { ok: false, reason: 'timeout' }
  clock.at = Date.parse('2026-12-16T00:01:00Z')
  await sampler.refresh()
  const row = sampler.report()?.readings[0]

  assert.equal(row?.fetchedAt, '2026-12-15T23:58:00.000Z')
  assert.equal(row?.data?.free_model_daily_requests, undefined)
  assert.equal(row?.data?.limit, 20)
  // A budget that starts over each day is gone with the day, too.
  answer = ok({ limit_reset: 'daily' })
  clock.at = Date.parse('2026-12-16T23:59:00Z')
  await sampler.changed()
  answer = { ok: false, reason: 'timeout' }
  clock.at = Date.parse('2026-12-17T00:02:00Z')
  await sampler.changed()
  assert.deepEqual(sampler.report()?.readings[0]?.data, { limit_reset: 'daily' })
})

test('another owner, or none, starts over; a late answer for the last one is dropped', async (t) => {
  const gate = deferred<OpenRouterReadResult>()
  let calls = 0
  const { sampler, state, reads } = harness([source('k1')], () => {
    calls++

    return calls === 1 ? gate.promise : Promise.resolve(ok({ limit_remaining: 3 }))
  })

  t.after(sampler.stop)
  const late = sampler.refresh()

  await new Promise((resolve) => setImmediate(resolve))
  state.owner = null
  await sampler.refresh()
  gate.resolve(ok())
  await late
  assert.equal(sampler.report(), undefined)
  assert.deepEqual(sampler.cacheKeys(), [])
  state.owner = 'u2'
  await sampler.refresh()
  assert.equal(reads.length, 2)
  assert.equal(sampler.report()?.readings[0]?.data?.limit_remaining, 3)
})

test('stopping clears the figures and a late answer publishes nothing', async (t) => {
  const gate = deferred<OpenRouterReadResult>()
  const { sampler, notified } = harness([source('k1')], () => gate.promise)

  t.after(sampler.stop)
  const late = sampler.refresh()

  await new Promise((resolve) => setImmediate(resolve))
  sampler.stop()
  gate.resolve(ok())
  await late
  assert.equal(sampler.report(), undefined)
  assert.equal(notified(), 0)
})

test('no more than four keys are read at once, and no key is a cache key', async (t) => {
  let running = 0
  let most = 0
  const gates: (() => void)[] = []
  const keys = Array.from({ length: 9 }, (_, i) => `sk-or-v1-${String(i)}`)
  const { sampler } = harness(
    keys.map((key, i) =>
      source(key, `0f0e0d0c-0b0a-4908-8706-0504030201${String(i).padStart(2, '0')}`),
    ),
    async () => {
      running++
      most = Math.max(most, running)
      await new Promise<void>((resolve) => gates.push(resolve))
      running--

      return ok()
    },
  )

  t.after(sampler.stop)
  const progress = { settled: false }
  const pass = sampler.refresh().finally(() => {
    progress.settled = true
  })

  while (!progress.settled) {
    await new Promise((resolve) => setImmediate(resolve))
    gates.shift()?.()
  }
  await pass
  assert.equal(most, OPENROUTER_MAX_CONCURRENT)
  assert.equal(sampler.report()?.readings.length, 9)
  const cached = sampler.cacheKeys()

  assert.equal(cached.length, 9)
  for (const key of keys) assert.ok(!cached.some((entry) => entry.includes(key)))
})

function memoryStore(): KeyStore {
  const items = new Map<string, string>()

  return {
    get: async (account) => items.get(account) ?? null,
    set: async (account, value) => {
      items.set(account, value)
    },
    delete: async (account) => items.delete(account),
  }
}

test('each OpenCode reads its own OpenRouter connection’s key, and only OpenRouter’s', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'openrouter-sources-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = memoryStore()
  const added = '0f0e0d0c-0b0a-4908-8706-050403020100'
  const other = '1f0e0d0c-0b0a-4908-8706-050403020100'
  const pending = '2f0e0d0c-0b0a-4908-8706-050403020100'
  const dir = (instance?: string) =>
    instance
      ? path.join(root, 'instances', instance, 'users', 'u1')
      : path.join(root, 'users', 'u1')
  const openrouter = { type: 'openai-chat', name: 'OpenRouter', models: ['m'] }

  await saveCustomProvider(store, dir(), 'opencode', {
    ...openrouter,
    baseUrl: 'https://openrouter.ai/api/v1/',
    apiKey: 'sk-own',
  })
  await saveCustomProvider(store, dir(added), 'opencode', {
    ...openrouter,
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-added',
  })
  await saveCustomProvider(store, dir(other), 'opencode', {
    ...openrouter,
    baseUrl: 'https://openrouter.ai.example.com/api/v1',
    apiKey: 'sk-lookalike',
  })
  await saveCustomProvider(store, dir(pending), 'opencode', {
    ...openrouter,
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-pending',
  })
  const sources = openCodeOpenRouterSources(root, store, 'u1', [
    { instanceId: added, provider: 'opencode', state: 'ready' },
    { instanceId: other, provider: 'opencode', state: 'ready' },
    { instanceId: pending, provider: 'opencode', state: 'pending' },
    { instanceId: added, provider: 'codex' },
  ])

  assert.deepEqual(
    sources.map((row) => row.instanceId),
    [undefined, added],
  )
  assert.deepEqual(await Promise.all(sources.map((row) => row.key())), ['sk-own', 'sk-added'])
  // Another owner's directory has nothing.
  assert.deepEqual(openCodeOpenRouterSources(root, store, 'u2', []), [])
  const waiting = deferred<void>()
  const readStarted = deferred<void>()
  const slowStore = {
    ...store,
    get: async (account: string) => {
      const previous = await store.get(account)

      readStarted.resolve()
      await waiting.promise

      return previous
    },
  }
  const resolving = openCodeOpenRouterSources(root, slowStore, 'u1', [])[0]?.key()

  await readStarted.promise
  // A key replaced meanwhile is not the one this connection was saved with.
  await saveCustomProvider(store, dir(), 'opencode', {
    ...openrouter,
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-rotated',
  })
  waiting.resolve()
  assert.equal(await resolving, null)
  assert.equal(await sources[0]?.key(), null)
  // Removed: nothing to read.
  await saveCustomProvider(store, dir(added), 'opencode', null)
  assert.equal(await sources[1]?.key(), null)
})

test('old figures disappear while a replacement key is still being read', async (t) => {
  const pending = deferred<OpenRouterReadResult>()
  const { sampler, state } = harness([source('old')], (key) =>
    key === 'old' ? Promise.resolve(ok()) : pending.promise,
  )

  t.after(sampler.stop)
  await sampler.refresh()
  state.sources = [source('replacement')]
  const refreshed = sampler.changed()

  try {
    assert.equal(sampler.report(), undefined)
  } finally {
    pending.resolve(ok())
    await refreshed
  }
})

test('a status frame cannot carry the previous owner’s figures before refresh', async (t) => {
  const { sampler, state } = harness([source('old')])

  t.after(sampler.stop)
  await sampler.refresh()
  state.owner = 'u2'
  assert.equal(sampler.report(), undefined)
})
