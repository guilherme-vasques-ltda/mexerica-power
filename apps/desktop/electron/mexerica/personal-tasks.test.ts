import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

const id = '0123456789abcdef01234567'
const account = {
  api: 'https://example.invalid',
  userId: id,
  token: 'session',
  signal: new AbortController().signal,
}

mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => account,
    accountSignal: () => account.signal,
    stillCurrent: () => {},
  },
})

const { personalTasksChannels } = await import('./personal-tasks.ts')

test('a personal tasks request says which client build sent it', async (t) => {
  const send = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  const scope = { teamId: id, userId: id, server: account.api }

  await personalTasksChannels['mexerica:personalTasks'](null, scope, { kind: 'capability' })
  const headers = new Headers(send.mock.calls[0].arguments[1]?.headers)

  assert.equal(headers.get(CLIENT_VERSION_HEADER), CLIENT_VERSION_VALUE)
})
