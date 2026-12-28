import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('../analytics.ts', { namedExports: { captureMain: () => {} } })
mock.module('../client-version.ts', {
  namedExports: { CLIENT_VERSION_HEADER: 'x-test', CLIENT_VERSION_VALUE: 'test' },
})
mock.module('../auth/request-context.ts', {
  namedExports: {
    requestContext: async () => ({
      epoch: 0,
      api: 'https://a.example.test',
      token: 't',
      userId: 'u',
      signal: new AbortController().signal,
    }),
  },
})

const { deletePersonalCredential } = await import('./personal-credentials.ts')

test('a disconnect tells the app when Google did not confirm it; an older server never says', async (t) => {
  let answer = new Response(null, { status: 204 })

  t.mock.method(globalThis, 'fetch', async () => answer)
  assert.deepEqual(await deletePersonalCredential('gmail', 't', 'c'), { revoked: true })
  answer = Response.json({ revoked: false })
  assert.deepEqual(await deletePersonalCredential('gmail', 't', 'c'), { revoked: false })
})
