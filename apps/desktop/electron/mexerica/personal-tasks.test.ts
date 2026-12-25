import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const id = 'a'.repeat(24)
const account = { api: 'https://server.test', userId: id, token: 'signed-in', signal: undefined }

mock.module('../account-request.ts', {
  namedExports: {
    accountSignal: () => undefined,
    signedIn: async () => account,
    stillCurrent: () => {},
  },
})

const { personalTasksChannels } = await import('./personal-tasks.ts')

test('a change asks for the saved list only when the page wants it', async (t) => {
  const asked: (string | null)[] = []

  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    asked.push(new Headers(init.headers).get('Prefer'))

    return Response.json({ revision: 1 })
  })
  const scope = { teamId: id, userId: id, server: account.api }
  const operation = { kind: 'item.complete', id: 'task', baseRev: 1, opId: 'op' } as const
  const send = personalTasksChannels['mexerica:personalTasks']

  await send(undefined, scope, { kind: 'apply', operation })
  await send(undefined, scope, { kind: 'apply', operation, list: true })

  assert.deepEqual(asked, [null, 'return=representation'])
})
