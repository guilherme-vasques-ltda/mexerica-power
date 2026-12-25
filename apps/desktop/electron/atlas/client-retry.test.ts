// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('../analytics.ts', { namedExports: { captureMain: () => {} } })
mock.module('../client-version.ts', {
  namedExports: { CLIENT_VERSION_HEADER: 'x-test', CLIENT_VERSION_VALUE: 'test' },
})

const account = {
  epoch: 0,
  api: 'https://a.example.test',
  token: 't',
  userId: 'u',
  signal: new AbortController().signal,
}

mock.module('../auth/request-context.ts', { namedExports: { requestContext: async () => account } })

const { call, fetchWithRetry } = await import('./client.ts')

function failWith(error: Error) {
  let calls = 0

  mock.method(globalThis, 'fetch', () => {
    calls += 1

    return Promise.reject(error)
  })

  return () => calls
}

test('a quick connection failure is retried', async () => {
  const calls = failWith(new TypeError('net::ERR_NETWORK_CHANGED'))

  await assert.rejects(fetchWithRetry(account, '/x', {}))
  assert.equal(calls(), 3)
})

test('a POST is sent again only when it never reached the server, or when it is safe to repeat', async (t) => {
  // The waits between attempts, skipped.
  t.mock.method(globalThis, 'setTimeout', (next: () => void) => setImmediate(next))
  const sent = async (error: string, method: string, retry?: boolean) => {
    const calls = failWith(new Error(`net::${error}`))

    await assert.rejects(call(method, '/x', undefined, { account, retry }))

    return calls()
  }

  // Chromium's names, as net.fetch reports them.
  for (const lost of ['ERR_CONNECTION_RESET', 'ERR_EMPTY_RESPONSE', 'ERR_NETWORK_CHANGED']) {
    assert.equal(await sent(lost, 'POST'), 1, lost)
    assert.equal(await sent(lost, 'POST', true), 3, lost)
    assert.equal(await sent(lost, 'GET'), 3, lost)
  }
  for (const unmade of [
    'ERR_ADDRESS_UNREACHABLE',
    'ERR_CONNECTION_REFUSED',
    'ERR_CONNECTION_TIMED_OUT',
    'ERR_INTERNET_DISCONNECTED',
    'ERR_NAME_NOT_RESOLVED',
    'ERR_PROXY_CONNECTION_FAILED',
  ]) {
    assert.equal(await sent(unmade, 'POST'), 3, unmade)
    assert.equal(await sent(unmade, 'POST', false), 1, unmade)
  }
})

test('looking at, installing and updating skills are sent again; sharing one is not', async (t) => {
  t.mock.method(globalThis, 'setTimeout', (next: () => void) => setImmediate(next))
  const skills = await import('./team-extras.ts')
  const { skillPackChannels: packs } = await import('../mexerica/skill-packs.ts')
  const sent = async (press: () => Promise<unknown>) => {
    const calls = failWith(new Error('net::ERR_CONNECTION_RESET'))

    await assert.rejects(press())

    return calls()
  }

  for (const safe of [
    () => skills.teamSkillsGithubPreview('t', 'a/b'),
    () => skills.teamSkillsGithubInstall('t', { source: 'a/b', commitSha: 'c', names: ['n'] }),
    () => skills.teamSkillsGithubUpdates('t'),
    () => skills.teamSkillsGithubUpdate('t', { names: ['n'], overwriteEdited: [], commits: {} }),
    () => packs['mexerica:skillPackPreview'](null, 't', 'p'),
    () => packs['mexerica:skillPackUpdates'](null, 't', 'p'),
  ])
    assert.equal(await sent(safe), 3, String(safe))
  assert.equal(await sent(() => skills.teamSkillsPromote('t', 'n')), 1)
})

test('an attempt that used up its timeout is not retried', async () => {
  const calls = failWith(
    new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
  )

  await assert.rejects(fetchWithRetry(account, '/x', {}), { name: 'TimeoutError' })
  assert.equal(calls(), 1)
})

test('a strict read rejects redirection and does not cache or reuse the capability', async (t) => {
  let reads = 0
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(init.redirect, 'error')
    assert.equal(init.cache, 'no-store')
    assert.equal(new Headers(init.headers).has('if-none-match'), false)
    reads += 1
    if (reads === 2) return new Response(null, { status: 302 })

    return Response.json({ boxAvailable: true }, { headers: { etag: '"available"' } })
  })

  const read = () =>
    call('GET', '/agent/devices', undefined, {
      account,
      noRedirect: true,
      retry: false,
    })

  assert.deepEqual(await read(), { boxAvailable: true })
  await assert.rejects(read(), /302/)
  assert.equal(fetch.mock.callCount(), 2)
})
