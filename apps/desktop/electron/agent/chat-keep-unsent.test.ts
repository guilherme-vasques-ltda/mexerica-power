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

const events: { type: string }[] = []

mock.module('./http.ts', {
  namedExports: {
    agentAccount: async () => ({
      api: 'https://chat.invalid',
      token: 'fixture',
      userId: 'ana',
      signal: new AbortController().signal,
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
mock.module('./stream-errors.ts', {
  namedExports: {
    ...(await import('./stream-errors.ts')),
    abortableSleep: async () => {},
  },
})

const { PageAccessError } = await import('../../shared/mexerica/page-access.ts')
const { startChat } = await import('./chat.ts')
const { onUnsentMessage } = await import('../mexerica/keep-unsent.ts')
const { engineHold } = await import('../mexerica/engine-hold.ts')
const args = {
  streamId: 'stream',
  sessionId: 'conversation',
  teamId: 'team',
  messages: [{ id: 'request', role: 'user' }],
}
const posts = () => {
  const calls: string[] = []

  mock.method(globalThis, 'fetch', async (url: unknown) => {
    if (!String(url).endsWith('/agent/chat')) return new Response(null, { status: 204 })
    calls.push(String(url))
    throw new TypeError('fetch failed')
  })

  return calls
}

test('a send that never got an answer is handed to this device after three tries', async () => {
  const kept: unknown[] = []
  const calls = posts()

  onUnsentMessage(async (_account, { messages }, teamId) => {
    kept.push([messages.at(-1), teamId])

    return true
  })
  events.length = 0
  await startChat({ ...args, keepUnsent: 'turn' })
  assert.equal(calls.length, 3)
  assert.deepEqual(kept, [[{ id: 'request', role: 'user' }, 'team']])
  assert.deepEqual(
    events.map(({ type }) => type),
    ['kept', 'end'],
  )
})

test('any other send still says it could not be confirmed', async () => {
  const calls = posts()

  onUnsentMessage(() => Promise.reject(new Error('must not be asked')))
  events.length = 0
  await startChat(args)
  assert.ok(calls.length > 3)
  assert.deepEqual(
    events.map(({ type }) => type),
    ['chat-unconfirmed', 'end'],
  )
})

const refused = (details?: unknown) =>
  mock.method(globalThis, 'fetch', async () =>
    Response.json(
      { error: { code: 'runtime_not_accepting_message', message: 'Busy', details } },
      { status: 409 },
    ),
  )
const typesOf = () => events.map(({ type }) => type)

test('a send the AI cannot take yet is handed to this device at once', async () => {
  const why: string[] = []

  refused()
  onUnsentMessage(async (_account, _args, _teamId, reason) => {
    why.push(reason)

    return true
  })
  events.length = 0
  await startChat({ ...args, keepUnsent: 'turn' })
  assert.deepEqual(why, ['busy'])
  assert.deepEqual(typesOf(), ['kept', 'end'])
})

test('one this device cannot keep, or refused for a full machine, says so as before', async () => {
  refused()
  onUnsentMessage(async () => false)
  events.length = 0
  await startChat({ ...args, keepUnsent: 'turn' })
  await startChat(args)
  assert.deepEqual(typesOf(), ['runtime-not-ready', 'end', 'runtime-not-ready', 'end'])

  refused({ reason: 'machine_memory_full', percent: 95, limit: 90 })
  onUnsentMessage(() => Promise.reject(new Error('must not be asked')))
  events.length = 0
  await startChat({ ...args, keepUnsent: 'turn' })
  assert.deepEqual(events[0], {
    type: 'runtime-not-ready',
    message: 'Busy',
    memory: { percent: 95, limit: 90 },
  })
})

test('a send a stopping server refuses is handed to this device at once', async () => {
  const why: string[] = []
  let calls = 0

  mock.method(globalThis, 'fetch', async (url: unknown) => {
    if (!String(url).endsWith('/agent/chat')) return new Response(null, { status: 204 })
    calls += 1

    return Response.json(
      { error: { code: 'server_draining', message: 'Server is shutting down; please retry' } },
      { status: 503 },
    )
  })
  onUnsentMessage(async (_account, _args, _teamId, reason) => {
    why.push(reason)

    return true
  })
  events.length = 0
  await startChat({ ...args, keepUnsent: 'first' })
  assert.equal(calls, 1)
  assert.deepEqual(why, ['draining'])
  assert.deepEqual(typesOf(), ['kept', 'end'])

  onUnsentMessage(async () => false)
  events.length = 0
  await startChat({ ...args, keepUnsent: 'first' })
  assert.deepEqual(typesOf(), ['chat-unconfirmed', 'end'])
})

test('a turn that no window shows is heard by who started it, and by no window', async () => {
  const heard: string[] = []

  refused()
  events.length = 0
  await startChat(args, (event) => void heard.push((event as { type: string }).type))
  assert.deepEqual(heard, ['runtime-not-ready', 'end'])
  assert.deepEqual(events, [])
})

const runtimeId = 'local_ana_fixture-device_codex'

function pending() {
  let resolve = () => {}
  const promise = new Promise<void>((done) => {
    resolve = done
  })

  return { promise, resolve }
}

test('a send during an update of its agent is handed to this device without a try', async () => {
  const calls = posts()
  const held = pending()
  const done = engineHold.update('codex', () => held.promise)

  onUnsentMessage(async () => true)
  events.length = 0
  await startChat({ ...args, runtimeId, keepUnsent: 'turn' })
  assert.deepEqual(calls, [])
  assert.deepEqual(typesOf(), ['kept', 'end'])
  held.resolve()
  await done
})

test('one this device cannot keep waits for the update, then goes', async () => {
  const calls = posts()
  const held = pending()
  const done = engineHold.update('codex', () => held.promise)

  events.length = 0
  const sent = startChat({ ...args, runtimeId })

  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(calls, [])
  held.resolve()
  await done
  await sent
  assert.ok(calls.length > 0)
  assert.equal(engineHold.busy(), false)
})

test('a send the page’s address turns away is handed over at once, and knows if it may have left', async () => {
  const why: string[] = []
  const answers = [
    [() => Promise.reject(new PageAccessError())],
    [() => Promise.reject(new TypeError('cut')), () => Promise.reject(new PageAccessError())],
  ]

  onUnsentMessage(async (_account, _args, _teamId, reason) => {
    why.push(reason)

    return true
  })
  for (const steps of answers) {
    let calls = 0

    mock.method(globalThis, 'fetch', async (url: unknown) =>
      String(url).endsWith('/agent/chat') ? steps[calls++]!() : new Response(null, { status: 204 }),
    )
    events.length = 0
    await startChat({ ...args, keepUnsent: 'turn' })
    assert.equal(calls, steps.length)
    assert.deepEqual(typesOf(), ['kept', 'end'])
  }
  assert.deepEqual(why, ['turned-away', 'unanswered'])
})
