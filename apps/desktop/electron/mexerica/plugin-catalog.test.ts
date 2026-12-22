// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const account = { api: 'https://api.example.invalid', token: 'account-token' }
const plugin = {
  id: 'mexerica.capy',
  name: 'Capy',
  description: 'Delegates.',
  version: '1.0.0',
  origin: 'builtin',
  kind: ['delegation'],
  state: 'available',
}
const calls: string[][] = []
let answers: Record<string, () => unknown> = {}
let changed = false

mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: async () => account,
    callJson: async (method: string, path: string) => {
      calls.push([method, path])
      const answer = answers[path]

      if (!answer) throw Object.assign(new Error('HTTP 404'), { status: 404 })

      return answer()
    },
  },
})
mock.module('../account-request.ts', {
  namedExports: {
    stillCurrent: () => {
      if (changed) throw new Error('Account changed')
    },
  },
})
mock.module('./t3-oauth.ts', { namedExports: { t3Authorize: async () => '' } })
const { readPluginCatalog } = await import('./plugins.ts')

const CAP = '/mexerica-plugins/v1/team/capabilities'
const CAT = '/mexerica-plugins/v1/team/catalog'
const announced = () => ({ platform: { version: 1, apiVersion: 1 } })
const run = (next: Record<string, () => unknown>) => {
  calls.length = 0
  answers = next

  return readPluginCatalog('team')
}

test('server N: asks capabilities first, then reads the catalog with GET only', async () => {
  const result = await run({ [CAP]: announced, [CAT]: () => ({ version: 1, plugins: [plugin] }) })

  assert.deepEqual(result, { available: true, plugins: [plugin] })
  assert.deepEqual(calls, [
    ['GET', CAP],
    ['GET', CAT],
  ])
})

test('server N-1 (no route): falls back and never reads the catalog', async () => {
  assert.deepEqual(await run({}), { available: false })
  assert.deepEqual(calls, [['GET', CAP]])
})

test('capabilities without the platform fall back without a catalog call', async () => {
  assert.deepEqual(await run({ [CAP]: () => ({ platform: { version: 2, apiVersion: 1 } }) }), {
    available: false,
  })
  assert.deepEqual(await run({ [CAP]: () => ({}) }), { available: false })
  assert.deepEqual(calls, [['GET', CAP]])
})

test('401, 403 and timeout fall back, never succeed', async () => {
  for (const status of ['HTTP 401', 'HTTP 403', 'The operation timed out'])
    assert.deepEqual(
      await run({
        [CAP]: () => {
          throw new Error(status)
        },
      }),
      { available: false },
    )
  assert.deepEqual(
    await run({
      [CAP]: announced,
      [CAT]: () => {
        throw new Error('HTTP 403')
      },
    }),
    { available: false },
  )
})

test('an invalid catalog shape falls back', async () => {
  assert.deepEqual(await run({ [CAP]: announced, [CAT]: () => ({ version: 1, plugins: [{}] }) }), {
    available: false,
  })
  assert.deepEqual(await run({ [CAP]: announced, [CAT]: () => 'html' }), { available: false })
})

test('an account switch while reading fails the call instead of answering for the old account', async () => {
  changed = true
  try {
    await assert.rejects(
      run({ [CAP]: announced, [CAT]: () => ({ version: 1, plugins: [plugin] }) }),
      /Account changed/,
    )
  } finally {
    changed = false
  }
})

test('preload sends only the team to the dedicated catalog channel', async () => {
  const sent: unknown[][] = []

  mock.module('electron', {
    namedExports: {
      ipcRenderer: {
        invoke: (...args: unknown[]) => {
          sent.push(args)

          return Promise.resolve({ available: false })
        },
      },
    },
  })
  const { pluginsPreloadApi } = await import('./plugins-preload.ts')

  assert.deepEqual(await pluginsPreloadApi.mexericaPluginCatalog('team'), { available: false })
  assert.deepEqual(sent, [['mexerica:plugin-catalog', 'team']])
})
