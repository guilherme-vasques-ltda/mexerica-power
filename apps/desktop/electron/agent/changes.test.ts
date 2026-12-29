import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('../client-version.ts', {
  namedExports: { CLIENT_VERSION_HEADER: 'x-test', CLIENT_VERSION_VALUE: 'test' },
})
mock.module('./http.ts', {
  namedExports: {
    agentAccount: async () => ({
      api: 'https://a.example.test',
      token: 'tok',
      signal: new AbortController().signal,
    }),
  },
})
const told: unknown[] = []

mock.module('./notify.ts', {
  namedExports: { broadcast: (_channel: string, change: unknown) => told.push(change) },
})

const { followAgentChanges } = await import('./changes.ts')

const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 10))
}

test('a team the backend refuses is not asked for again until a window follows it again', async () => {
  const fetched = mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'forbidden' } }, { status: 403 }),
  )

  try {
    followAgentChanges('gone')
    await until(() => fetched.mock.callCount() > 0)
    // Long enough for the first retry, which comes after 1 s.
    await new Promise((r) => setTimeout(r, 1_200))
    assert.equal(fetched.mock.callCount(), 1)

    followAgentChanges('gone')
    await until(() => fetched.mock.callCount() > 1)
    assert.equal(fetched.mock.callCount(), 2)
  } finally {
    fetched.mock.restore()
  }
})

test('a changed list row is passed on, and a value this version does not know is not', async () => {
  const lines = ['activity', 'later'].map(
    (listedRow) => `data: ${JSON.stringify({ sessionId: 'a', revision: '', listedRow })}\n\n`,
  )
  const fetched = mock.method(globalThis, 'fetch', async () =>
    fetched.mock.callCount() ? new Response(null, { status: 404 }) : new Response(lines.join('')),
  )

  try {
    told.length = 0
    followAgentChanges('rows')
    await until(() => told.length > 3)
    assert.deepEqual(told.slice(1, 3), [
      { teamId: 'rows', sessionId: 'a', listedRow: 'activity' },
      { teamId: 'rows', sessionId: 'a' },
    ])
    // The 404 ends the follow; without it the retry would outlive this test.
    await until(() => fetched.mock.callCount() > 1)
    await new Promise((r) => setTimeout(r, 300))
    assert.equal(fetched.mock.callCount(), 2)
  } finally {
    fetched.mock.restore()
  }
})
