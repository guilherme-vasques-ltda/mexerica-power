// Original clean-room tests for Mexerica (MEP-898).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AtlasHttpError } from '../agent/http.ts'
import { runMemorySearch, runMessageSearch } from './search.ts'

const fakeAccount = async () => ({ api: 'https://api.test', token: 'tok', userId: 'u1' }) as never

test('forwards search params and returns ok response', async () => {
  const calls: string[] = []
  const payload = { hits: [], nextCursor: null, hasMore: false, indexingPending: true }
  const res = await runMessageSearch(
    '64b5f1c2e4b0a1d2c3e4f501',
    { q: 'deploy', limit: 10 },
    {
      getAccount: fakeAccount,
      callApi: (async (_method: string, path: string) => {
        calls.push(path)

        return payload
      }) as never,
    },
  )

  assert.deepEqual(res, { ok: true, value: payload })
  assert.equal(calls.length, 1)
  assert.ok(calls[0]!.startsWith('/mexerica-search/messages?'))
})

test('maps AtlasHttpError 404/403 and network errors to structured IPC failures', async () => {
  const notFound = await runMessageSearch(
    '64b5f1c2e4b0a1d2c3e4f501',
    { q: 'deploy' },
    {
      getAccount: fakeAccount,
      callApi: (async () => {
        throw new AtlasHttpError('Not found', 404, 'not_found')
      }) as never,
    },
  )

  assert.equal(notFound.ok, false)
  if (!notFound.ok) assert.equal(notFound.status, 404)

  const offline = await runMessageSearch(
    '64b5f1c2e4b0a1d2c3e4f501',
    { q: 'deploy' },
    {
      getAccount: fakeAccount,
      callApi: (async () => {
        throw new Error('ECONNREFUSED')
      }) as never,
    },
  )

  assert.equal(offline.ok, false)
  if (!offline.ok) assert.equal(offline.status, 0)
})

test('memories are asked for by team and words, and an older server answers 404 as data', async () => {
  const calls: string[] = []
  const team = '64b5f1c2e4b0a1d2c3e4f501'
  const ask = (query: string, callApi: unknown) =>
    runMemorySearch(team, query, { getAccount: fakeAccount, callApi: callApi as never })
  const value = { items: [], hasMore: false }

  assert.deepEqual(
    await ask(' frete & prazo ', async (_method: string, path: string) => {
      calls.push(path)

      return value
    }),
    { ok: true, value },
  )
  assert.deepEqual(calls, [`/mexerica-search/memories?teamId=${team}&q=frete+%26+prazo`])
  const old = await ask('frete', async () => {
    throw new AtlasHttpError('Not found', 404, 'not_found')
  })

  assert.equal(!old.ok && old.status, 404)
  assert.equal((await ask('f', async () => value)).ok, false)
})
