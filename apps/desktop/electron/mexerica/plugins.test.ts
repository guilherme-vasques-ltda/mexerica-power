// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'node:test'

const events: unknown[] = []
const account = { api: 'https://api.example.invalid', token: 'account-token' }
const snapshot = { destinations: [], plans: [], providers: [] }
let changed = false

mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: async () => {
      events.push('account')

      return account
    },
    callJson: async (...args: unknown[]) => {
      events.push(args)

      return snapshot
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
mock.module('./t3-oauth.ts', {
  namedExports: {
    t3Authorize: async (endpoint: string) => {
      events.push(['oauth', endpoint])

      return 'oauth-secret'
    },
  },
})
const { runPlugin } = await import('./plugins.ts')

test('T3 OAuth token is used only in main HTTP request; renderer gets snapshot', async () => {
  events.length = 0
  const result = await runPlugin('team', {
    kind: 'connect',
    name: 'Checkout',
    target: { provider: 't3', project: 'p', endpoint: 'https://env.t3coderelay.com/mcp' },
    token: 'ignored-renderer-token',
    grants: {},
  })

  assert.equal(result, snapshot)
  assert.equal(JSON.stringify(result).includes('oauth-secret'), false)
  assert.equal(events[0], 'account')
  assert.deepEqual(events[1], ['oauth', 'https://env.t3coderelay.com/mcp'])
  const request = events[2] as unknown[]

  assert.deepEqual(request.slice(0, 2), [
    'POST',
    '/mexerica-plugins/team?services=capy,devin,cursor,paradev,t3,cloudroom',
  ])
  assert.equal((request[2] as { token: string }).token, 'oauth-secret')
  assert.equal(request[4], account)
})
test('account switch while authorizing prevents connecting under a new account', async () => {
  changed = true
  events.length = 0
  try {
    await assert.rejects(
      runPlugin('team', {
        kind: 'connect',
        name: 'Checkout',
        target: { provider: 't3', project: 'p', endpoint: 'https://env.t3coderelay.com/mcp' },
        token: '',
        grants: {},
      }),
      /Account changed/,
    )
    assert.equal(events.length, 2)
  } finally {
    changed = false
  }
})

test('reauthorize preserves the destination id and obtains its new token only in main', async () => {
  events.length = 0
  await runPlugin('team', {
    kind: 'reauthorize',
    id: 'existing',
    endpoint: 'https://env.t3coderelay.com/mcp',
    token: 'ignored',
  })
  const request = events[2] as unknown[]

  assert.deepEqual(request[2], {
    kind: 'reauthorize',
    id: 'existing',
    endpoint: 'https://env.t3coderelay.com/mcp',
    token: 'oauth-secret',
  })
})

test('preload sends the scoped operation to the dedicated Plugins channel', async () => {
  const calls: unknown[][] = []

  mock.module('electron', {
    namedExports: {
      ipcRenderer: {
        invoke: (...args: unknown[]) => {
          calls.push(args)

          return Promise.resolve(snapshot)
        },
      },
    },
  })
  const { pluginsPreloadApi } = await import('./plugins-preload.ts')
  const op = { kind: 'list', sessionId: 'private' } as const

  assert.deepEqual(await pluginsPreloadApi.mexericaPlugins('team', op), snapshot)
  assert.deepEqual(calls, [['mexerica:plugins', 'team', op]])
})
