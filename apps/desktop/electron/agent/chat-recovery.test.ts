import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { mock, test } from 'node:test'

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !/\.[a-z]+$/u.test(specifier)) {
      try {
        return next(`${specifier}.ts`, context)
      } catch {
        return next(specifier, context)
      }
    }

    return next(specifier, context)
  },
})

let account = new AbortController()
const events: { type: string; data?: Record<string, unknown> }[] = []

mock.module('./http.ts', {
  namedExports: {
    agentAccount: async () => ({
      api: 'https://chat.invalid',
      token: 'fixture',
      signal: account.signal,
    }),
    teamIdFromUrl: () => undefined,
  },
})
mock.module('./notify.ts', {
  namedExports: {
    broadcast: (_: string, value: { event: (typeof events)[number] }) => events.push(value.event),
  },
})
mock.module('./local-exec.ts', { namedExports: { logLocalTool: () => {} } })
mock.module('../main/i18n.ts', { namedExports: { t: (key: string) => key } })
mock.module('../main/device-identity.ts', {
  namedExports: { readDeviceIdentity: () => ({ deviceId: 'fixture-device' }) },
})
mock.module('../client-version.ts', {
  namedExports: { CLIENT_VERSION_HEADER: 'x-test', CLIENT_VERSION_VALUE: 'test' },
})
mock.module('../analytics.ts', { namedExports: { captureMain: () => {} } })
mock.module('../mexerica/checkpoints/electron.ts', {
  namedExports: { rememberConversationFolder: () => {} },
})
mock.module('../mexerica/mcp-catalog.ts', { namedExports: { catalogDevelopment: () => false } })
mock.module('../project-workspaces/turns.ts', {
  namedExports: { beginWorkspaceTurn: async () => undefined },
})

const { startChat } = await import('./chat.ts')

const args = {
  streamId: 'stream',
  sessionId: 'conversation',
  teamId: 'team',
  messages: [{ id: 'request', role: 'user' }],
  continueAfterInterruption: true,
  resumeReason: 'permission-decision' as const,
}
const flush = () => new Promise((resolve) => setImmediate(resolve))
const responseError = (status: number, code: string) =>
  new Response(JSON.stringify({ error: { code, message: 'Fixture' } }), { status })
const sse = (...frames: Record<string, unknown>[]) =>
  new Response(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(''))
const answer = () =>
  sse(
    { type: 'text-delta', delta: 'Late fixture reply' },
    { type: 'atlas-turn-complete' },
    { type: 'atlas-stream-done' },
  )

for (const recovery of ['missing', 'active', 'flapping', 'account-changed'] as const) {
  test(`lost confirmation: ${recovery}, no second admission`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    account = new AbortController()
    events.length = 0
    let sends = 0
    let effects = 0
    let follows = 0

    const fetch = t.mock.method(globalThis, 'fetch', (url: unknown, request?: RequestInit) => {
      if (!isChat(url)) return new Response(null, { status: 204 })
      const body = JSON.parse(String(request?.body))

      assert.equal(body.teamId, args.teamId)
      assert.equal(body.id, args.sessionId)
      if (!body.resume) {
        sends++
        effects++

        return new Promise((_resolve, reject) => {
          request?.signal?.addEventListener('abort', () =>
            reject(new DOMException('', 'AbortError')),
          )
        })
      }

      follows++
      assert.deepEqual(body.messages, [])
      assert.equal(body.continueAfterInterruption, undefined)
      assert.equal(body.resumeReason, undefined)
      if (recovery === 'missing') return responseError(409, 'stream_not_resumable')
      if (recovery === 'flapping' && follows < 3) throw new TypeError('Fixture connection lost')

      return answer()
    })
    const run = startChat(args)

    await flush()
    t.mock.timers.tick(5_000)
    await flush()
    if (recovery === 'account-changed') account.abort()
    for (let i = 0; i < 4; i++) {
      t.mock.timers.tick(5_000)
      await flush()
    }
    await run
    assert.equal(sends, 1)
    assert.equal(effects, 1)
    assert.equal(follows, recovery === 'account-changed' ? 0 : recovery === 'flapping' ? 3 : 1)
    assert.equal(
      fetch.mock.calls.filter(({ arguments: [url] }) => isChat(url)).length,
      sends + follows,
    )
    assert.equal(
      events.filter((event) => event.type === 'chat-unconfirmed').length,
      recovery === 'missing' ? 1 : 0,
    )
    assert.equal(
      events.filter((event) => event.data?.type === 'text-delta').length,
      recovery === 'active' || recovery === 'flapping' ? 1 : 0,
    )
  })
}

test('a direct pre-admission stale transcript refusal permits one corrected send', async (t) => {
  events.length = 0
  account = new AbortController()
  const requests: { resume: boolean; baseIndex?: number }[] = []
  let effects = 0

  t.mock.method(globalThis, 'fetch', (url: unknown, request?: RequestInit) => {
    if (!isChat(url)) return new Response(null, { status: 204 })
    requests.push(JSON.parse(String(request?.body)))
    if (requests.length === 1) return responseError(409, 'transcript_out_of_sync')
    effects++

    return answer()
  })

  await startChat({ ...args, baseIndex: 2 })
  assert.deepEqual(
    requests.map(({ resume, baseIndex }) => [resume, baseIndex]),
    [
      [false, 2],
      [false, undefined],
    ],
  )
  assert.equal(effects, 1)
})

test('an explicit follow of a task already running never submits a fresh turn', async (t) => {
  events.length = 0
  account = new AbortController()
  let sends = 0
  let follows = 0

  t.mock.method(globalThis, 'fetch', (url: unknown, request?: RequestInit) => {
    if (!isChat(url)) return new Response(null, { status: 204 })
    const body = JSON.parse(String(request?.body))

    if (!body.resume) sends++
    else follows++
    assert.equal(body.resumeFrom, 2)

    return answer()
  })

  await startChat({ ...args, resume: true, resumeFrom: 2 })
  assert.equal(sends, 0)
  assert.equal(follows, 1)
  assert.equal(events.filter((event) => event.data?.type === 'text-delta').length, 1)
})

function isChat(url: unknown): boolean {
  return new URL(String(url)).pathname === '/agent/chat'
}

test('an ambiguous gateway error follows the original turn; a queued send stays queued', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  events.length = 0
  account = new AbortController()
  const modes: boolean[] = []

  t.mock.method(globalThis, 'fetch', (url: unknown, request?: RequestInit) => {
    if (!isChat(url)) return new Response(null, { status: 204 })
    const { resume } = JSON.parse(String(request?.body))

    modes.push(resume)
    if (modes.length === 1) return responseError(502, 'bad_gateway')
    if (modes.length === 2) return responseError(409, 'stream_not_resumable')

    return new Response('{}', { status: 202 })
  })
  const run = startChat(args)

  await flush()
  t.mock.timers.tick(1_000)
  await run
  assert.deepEqual(modes, [false, true])
  assert.equal(events.filter((event) => event.type === 'chat-unconfirmed').length, 1)

  events.length = 0
  await startChat({ ...args, streamId: 'queued' })
  assert.deepEqual(modes, [false, true, false])
  assert.deepEqual(
    events.map((event) => event.type),
    ['queued', 'end'],
  )
})

test('a server without review support never receives a normal send instead', async (t) => {
  account = new AbortController()
  events.length = 0
  const freshPosts: string[] = []

  t.mock.method(globalThis, 'fetch', (url: unknown, request?: RequestInit) => {
    const path = new URL(String(url)).pathname

    if (path === '/agent/review/chat' || isChat(url)) {
      const { resume } = JSON.parse(String(request?.body))

      if (!resume) freshPosts.push(path)

      return responseError(404, 'not_found')
    }

    return new Response(null, { status: 204 })
  })

  await startChat({
    ...args,
    continueAfterInterruption: false,
    resumeReason: undefined,
    requiredReview: true,
  })
  assert.deepEqual(freshPosts, ['/agent/review/chat'])
})
