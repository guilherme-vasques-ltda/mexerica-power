import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  forgetSessionVisits,
  parseSessionHistory,
  readPendingSessionMutations,
  readSessionHistory,
  recordSessionVisit,
  resetSessionHistorySyncState,
  sessionHistoryImportedKey,
  sessionHistoryKey,
  syncSessionHistory,
} from './sessionHistory.ts'

import type { SessionRecentsSnapshot, SessionVisit } from './sessionHistory.ts'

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
const atlasErr = (code: string, message = 'refused') =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message, code })}`)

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
          revision: 1,
        }
      },
      mexericaListSessionRecents: async (teamId: string) => {
        listCalls.push(teamId)

        return {
          visits: [
            { sessionId: 'remote-later', openedAt: 400 },
            { sessionId: 'remote-newest', openedAt: 300 },
          ],
          revision: 2,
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
    },
  )
})

test('offline visits and forgets persist across restarts and replay on reconnect', () => {
  let online = false
  let serverVisits: SessionVisit[] = [
    { sessionId: 'keep', openedAt: 200 },
    { sessionId: 'remove-me', openedAt: 100 },
  ]
  let revision = 1
  const replayedForgets: string[][] = []
  const replayedRecords: string[] = []

  return withBrowserEnv(
    {
      mexericaListSessionRecents: async () => {
        if (!online) throw new Error('network offline')

        return { visits: serverVisits, revision }
      },
      mexericaRecordSessionRecent: async (_teamId: string, sessionId: string, openedAt = 0) => {
        if (!online) throw new Error('network offline')
        replayedRecords.push(sessionId)
        revision += 1
        serverVisits = [
          { sessionId, openedAt },
          ...serverVisits.filter((v) => v.sessionId !== sessionId),
        ]

        return { visits: serverVisits, revision }
      },
      mexericaForgetSessionRecents: async (_teamId: string, sessionIds: string[]) => {
        if (!online) throw new Error('network offline')
        replayedForgets.push(sessionIds)
        revision += 1
        serverVisits = serverVisits.filter((v) => !sessionIds.includes(v.sessionId))

        return { visits: serverVisits, revision }
      },
    },
    async (storage) => {
      storage.set(sessionHistoryImportedKey('u1', 't1'), '1')
      storage.set(sessionHistoryKey('u1', 't1'), JSON.stringify(serverVisits))

      // Mutate while offline: both requests fail transiently, pending mutations stay persisted.
      recordSessionVisit('u1', 't1', 'visited-offline')
      forgetSessionVisits('u1', 't1', ['remove-me'])
      await flush()
      await flush()

      assert.equal(readPendingSessionMutations('u1', 't1').length, 2)

      // Simulate restart (in-memory state cleared, localStorage kept) and reconnect.
      resetSessionHistorySyncState()
      online = true
      const synced = await syncSessionHistory('u1', 't1')

      assert.deepEqual(replayedForgets, [['remove-me']])
      assert.deepEqual(replayedRecords, ['visited-offline'])
      assert.deepEqual(readPendingSessionMutations('u1', 't1'), [])
      assert.deepEqual(
        synced.map((v) => v.sessionId),
        ['visited-offline', 'keep'],
      )
    },
  )
})

test('definitive rejection drops pending record and prunes dead local entry', () =>
  withBrowserEnv(
    {
      mexericaRecordSessionRecent: async () => {
        throw atlasErr('not_found')
      },
      mexericaListSessionRecents: async () => ({ visits: [], revision: 1 }),
    },
    async (storage) => {
      storage.set(sessionHistoryImportedKey('u1', 't1'), '1')
      recordSessionVisit('u1', 't1', 'deleted-chat')
      await flush()
      await flush()
      assert.deepEqual(readPendingSessionMutations('u1', 't1'), [])
      assert.deepEqual(readSessionHistory('u1', 't1'), [])
    },
  ))

test('stale GET response cannot overwrite a newer confirmed POST (reverse order and lower revision)', () => {
  let resolveSlowGet!: (snapshot: SessionRecentsSnapshot) => void
  const order: string[] = []
  let listCount = 0

  return withBrowserEnv(
    {
      mexericaListSessionRecents: () => {
        listCount += 1
        order.push(`get-${String(listCount)}`)
        if (listCount === 1) {
          return new Promise<SessionRecentsSnapshot>((resolve) => {
            resolveSlowGet = resolve
          })
        }

        // Simulate a stale server response carrying an older revision (1 < 2).
        return Promise.resolve({
          visits: [{ sessionId: 'older', openedAt: 100 }],
          revision: 1,
        })
      },
      mexericaRecordSessionRecent: async (_teamId: string, sessionId: string, openedAt = 0) => {
        order.push(`post-${sessionId}`)

        return {
          visits: [
            { sessionId, openedAt },
            { sessionId: 'older', openedAt: 100 },
          ],
          revision: 2,
        }
      },
    },
    async (storage) => {
      storage.set(sessionHistoryImportedKey('u1', 't1'), '1')
      storage.set(
        sessionHistoryKey('u1', 't1'),
        JSON.stringify([{ sessionId: 'older', openedAt: 100 }]),
      )

      // 1. Start GET, then record a visit while GET is in flight.
      const syncPromise = syncSessionHistory('u1', 't1')

      recordSessionVisit('u1', 't1', 'just-opened')
      resolveSlowGet({ visits: [{ sessionId: 'older', openedAt: 100 }], revision: 1 })
      const afterReverseOrder = await syncPromise

      assert.deepEqual(order, ['get-1', 'post-just-opened'])
      assert.deepEqual(
        afterReverseOrder.map((v) => v.sessionId),
        ['just-opened', 'older'],
      )

      // 2. A subsequent GET returning a lower revision (1 < 2) must be discarded.
      const afterStaleGet = await syncSessionHistory('u1', 't1')

      assert.deepEqual(
        afterStaleGet.map((v) => v.sessionId),
        ['just-opened', 'older'],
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
        if (failCode) throw atlasErr(failCode)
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

      const offline = await syncSessionHistory('u1', 't1')

      assert.deepEqual(offline, [{ sessionId: 'cached', openedAt: 100 }])
      assert.equal(storage.get(sessionHistoryImportedKey('u1', 't1')), undefined)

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
