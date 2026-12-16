import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  forgetSessionVisits,
  parseSessionHistory,
  readSessionHistory,
  recordSessionVisit,
  resetSessionHistorySyncState,
  sessionHistoryImportedKey,
  sessionHistoryKey,
  syncSessionHistory,
} from './sessionHistory.ts'

import type { SessionVisit } from './sessionHistory.ts'

function withBrowserEnv(
  api: Record<string, unknown> | undefined,
  run: (storage: Map<string, string>) => Promise<void> | void,
) {
  const storage = new Map<string, string>()
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

  resetSessionHistorySyncState()
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: api ? { api } : {},
  })
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  })

  const restore = () => {
    resetSessionHistorySyncState()
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow)
    else Reflect.deleteProperty(globalThis, 'window')
    if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }

  try {
    const result = run(storage)

    if (result && typeof (result as Promise<void>).finally === 'function') {
      return (result as Promise<void>).finally(restore)
    }
    restore()

    return result
  } catch (error) {
    restore()
    throw error
  }
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

test('corrupt history is ignored and the preview batch is bounded', () => {
  assert.deepEqual(parseSessionHistory('{'), [])
  assert.deepEqual(parseSessionHistory('[null,{}, {"sessionId":"s","openedAt":"now"}]'), [])
  const entries = Array.from({ length: 20 }, (_, index) => ({
    sessionId: `s${index}`,
    openedAt: index,
  }))

  assert.equal(parseSessionHistory(JSON.stringify(entries)).length, 8)
})

test('visits are unique, newest first, and isolated by account and workspace', () =>
  withBrowserEnv(undefined, (storage) => {
    recordSessionVisit('u1', 't1', 'a')
    recordSessionVisit('u1', 't1', 'b')
    recordSessionVisit('u1', 't1', 'a')
    assert.deepEqual(
      readSessionHistory('u1', 't1').map((entry) => entry.sessionId),
      ['a', 'b'],
    )
    assert.deepEqual(readSessionHistory('u2', 't1'), [])
    assert.deepEqual(readSessionHistory('u1', 't2'), [])
    assert.notEqual(sessionHistoryKey('a.b', 'c'), sessionHistoryKey('a', 'b.c'))
    assert.equal(storage.values().next().value?.includes('title'), false)
  }))

test('first sync imports existing local history once, then uses list on subsequent loads', () => {
  const importedCalls: { teamId: string; visits: SessionVisit[] }[] = []
  const listCalls: string[] = []

  return withBrowserEnv(
    {
      mexericaImportSessionRecents: async (teamId: string, visits: SessionVisit[]) => {
        importedCalls.push({ teamId, visits })

        return {
          visits: [
            { sessionId: 'remote-newest', openedAt: 300 },
            { sessionId: 'local-1', openedAt: 200 },
          ],
        }
      },
      mexericaListSessionRecents: async (teamId: string) => {
        listCalls.push(teamId)

        return {
          visits: [
            { sessionId: 'remote-later', openedAt: 400 },
            { sessionId: 'remote-newest', openedAt: 300 },
          ],
        }
      },
    },
    async (storage) => {
      storage.set(
        sessionHistoryKey('u1', 't1'),
        JSON.stringify([{ sessionId: 'local-1', openedAt: 200 }]),
      )

      const first = await syncSessionHistory('u1', 't1')

      assert.equal(importedCalls.length, 1)
      assert.deepEqual(importedCalls[0], {
        teamId: 't1',
        visits: [{ sessionId: 'local-1', openedAt: 200 }],
      })
      assert.equal(listCalls.length, 0)
      assert.deepEqual(
        first.map((v) => v.sessionId),
        ['remote-newest', 'local-1'],
      )
      assert.equal(storage.get(sessionHistoryImportedKey('u1', 't1')), '1')

      const second = await syncSessionHistory('u1', 't1')

      assert.equal(importedCalls.length, 1)
      assert.deepEqual(listCalls, ['t1'])
      assert.deepEqual(
        second.map((v) => v.sessionId),
        ['remote-later', 'remote-newest'],
      )
      assert.deepEqual(
        readSessionHistory('u1', 't1').map((v) => v.sessionId),
        ['remote-later', 'remote-newest'],
      )
    },
  )
})

test('sync falls back to local cache when offline and stops hammering unsupported servers', () => {
  let listAttempts = 0
  let failCode: string | undefined

  return withBrowserEnv(
    {
      mexericaListSessionRecents: async () => {
        listAttempts += 1
        if (failCode) {
          throw new Error(
            `__ATLAS_API_ERROR__${JSON.stringify({ message: 'Not found', code: failCode })}`,
          )
        }
        throw new Error('network offline')
      },
      mexericaImportSessionRecents: async () => {
        listAttempts += 1
        throw new Error('network offline')
      },
    },
    async (storage) => {
      storage.set(
        sessionHistoryKey('u1', 't1'),
        JSON.stringify([{ sessionId: 'cached', openedAt: 100 }]),
      )

      // Transient network error preserves local fallback and does NOT mark imported.
      const offline = await syncSessionHistory('u1', 't1')

      assert.deepEqual(offline, [{ sessionId: 'cached', openedAt: 100 }])
      assert.equal(storage.get(sessionHistoryImportedKey('u1', 't1')), undefined)

      // Older server (route_not_found) disables further remote requests for this scope.
      failCode = 'route_not_found'
      storage.set(sessionHistoryImportedKey('u1', 't1'), '1')
      const unsupported1 = await syncSessionHistory('u1', 't1')
      const countAfter404 = listAttempts
      const unsupported2 = await syncSessionHistory('u1', 't1')

      assert.deepEqual(unsupported1, [{ sessionId: 'cached', openedAt: 100 }])
      assert.deepEqual(unsupported2, [{ sessionId: 'cached', openedAt: 100 }])
      assert.equal(listAttempts, countAfter404)
    },
  )
})

test('in-flight record survives concurrent list sync and forget syncs deletions to backend', () => {
  let resolveRecord!: (value: { visits: SessionVisit[] }) => void
  const forgottenCalls: { teamId: string; sessionIds: string[] }[] = []

  return withBrowserEnv(
    {
      mexericaListSessionRecents: async () => ({
        visits: [{ sessionId: 'older', openedAt: 100 }],
      }),
      mexericaRecordSessionRecent: () =>
        new Promise<{ visits: SessionVisit[] }>((resolve) => {
          resolveRecord = resolve
        }),
      mexericaForgetSessionRecents: async (teamId: string, sessionIds: string[]) => {
        forgottenCalls.push({ teamId, sessionIds })

        return { visits: [{ sessionId: 'older', openedAt: 100 }] }
      },
    },
    async (storage) => {
      storage.set(sessionHistoryImportedKey('u1', 't1'), '1')
      recordSessionVisit('u1', 't1', 'just-opened')

      const synced = await syncSessionHistory('u1', 't1')

      assert.deepEqual(
        synced.map((v) => v.sessionId),
        ['just-opened', 'older'],
      )

      resolveRecord({
        visits: [
          { sessionId: 'just-opened', openedAt: synced[0].openedAt },
          { sessionId: 'older', openedAt: 100 },
        ],
      })
      await flush()

      forgetSessionVisits('u1', 't1', ['just-opened'])
      await flush()
      assert.deepEqual(forgottenCalls, [{ teamId: 't1', sessionIds: ['just-opened'] }])
      assert.deepEqual(
        readSessionHistory('u1', 't1').map((v) => v.sessionId),
        ['older'],
      )
    },
  )
})
