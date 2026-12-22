import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { connectLocalStream } from '../../local-runtime/tunnel-streams.ts'

import { runHelper } from './helper.ts'
import {
  deviceAppsStreams,
  readDeviceAppsAccess,
  requestDeviceAppAccess,
  unsupportedReason,
} from './index.ts'
import { MAX_TEXT } from './protocol.ts'
import { answerCall, DeviceAppsStream } from './stream.ts'
import { createWriteLedger } from './writes.ts'

import type { HelperRequest } from './protocol.ts'
import type { DeviceAppsDeps } from './stream.ts'
import type { TunnelClientDeps } from '../../local-runtime/tunnel-streams.ts'

const mac = { platform: 'darwin' as const, darwinMajor: 24 }
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function deps(answer: unknown = { ok: true, data: {} }) {
  const calls: HelperRequest[] = []
  const value: DeviceAppsDeps = {
    unsupported: () => unsupportedReason(mac),
    writes: createWriteLedger(),
    run: async (request) => {
      calls.push(request)

      return answer
    },
  }

  return { value, calls }
}

/** As a backend sends it: a Notes call as version 3, any other as version 1. */
const call = (fields: Record<string, unknown>) =>
  JSON.stringify({
    t: 'call',
    v: fields.app === 'notes' ? 3 : 1,
    id: 'c1',
    session: 's',
    turn: 't',
    ...fields,
  })

const listEvents = (args: Record<string, unknown>) =>
  call({
    app: 'calendar',
    op: 'list_events',
    args: { from: '2026-12-01T00:00:00-03:00', to: '2026-12-08T00:00:00-03:00', ...args },
  })

const errorCode = (result: Awaited<ReturnType<typeof answerCall>>) =>
  result.ok ? 'ok' : result.error.code

test('a frame that is not a JSON call answers invalid without running the helper', async () => {
  const { value, calls } = deps()

  assert.deepEqual(await answerCall('not json', value), {
    t: 'result',
    v: 1,
    id: '',
    ok: false,
    error: { code: 'invalid', message: 'the frame is not JSON' },
  })
  assert.equal(errorCode(await answerCall('[1]', value)), 'invalid')
  assert.equal(
    errorCode(await answerCall(JSON.stringify({ t: 'data', v: 1, id: 'c1' }), value)),
    'invalid',
  )
  assert.equal(
    errorCode(
      await answerCall(JSON.stringify({ t: 'call', v: 1, app: 'calendar', op: 'status' }), value),
    ),
    'invalid',
  )
  assert.equal(calls.length, 0)
})

test('another protocol version answers unsupported', async () => {
  const { value, calls } = deps()

  for (const v of [3, 0, '1', '2', undefined]) {
    const result = await answerCall(call({ v, app: 'calendar', op: 'list_calendars' }), value)

    assert.equal(errorCode(result), 'unsupported')
    assert.equal(result.id, 'c1')
  }
  assert.equal(calls.length, 0)
})

test('a Notes call runs only in version 3, which no other app takes', async () => {
  const { value, calls } = deps({ ok: true, data: { notes: [] } })
  const search = { app: 'notes', op: 'search_notes', args: { query: 'Mercado' } }

  for (const v of [1, 2, 4])
    assert.equal(errorCode(await answerCall(call({ ...search, v }), value)), 'unsupported')
  assert.equal(
    errorCode(await answerCall(call({ app: 'calendar', op: 'list_calendars', v: 3 }), value)),
    'unsupported',
  )
  assert.equal(calls.length, 0)
  assert.equal(errorCode(await answerCall(call(search), value)), 'ok')
  assert.equal(calls.length, 1)
})

test('a call in version 2, as a backend sends each write, runs like one in version 1', async () => {
  const { value, calls } = deps({ ok: true, data: { calendars: [] } })

  for (const v of [1, 2]) {
    const result = await answerCall(call({ v, app: 'calendar', op: 'list_calendars' }), value)

    assert.deepEqual(result, { t: 'result', v: 1, id: 'c1', ok: true, data: { calendars: [] } })
  }
  assert.equal(calls.length, 2)
})

test('an unknown app or operation answers unsupported, request_access and location included', async () => {
  const { value, calls } = deps()

  for (const [app, op] of [
    ['calendar', 'drop_everything'],
    ['mail', 'list_messages'],
    ['calendar', 'request_access'],
    ['contacts', 'request_access'],
    ['location', 'current_location'],
    ['notes', 'constructor'],
    ['calendar', '__proto__'],
    ['notes', 'list_events'],
  ]) {
    assert.equal(
      errorCode(await answerCall(call({ app, op }), value)),
      'unsupported',
      `${app}.${op}`,
    )
  }
  assert.equal(calls.length, 0)
})

test('arguments outside the protocol limits answer invalid', async () => {
  const { value, calls } = deps()
  const cases = [
    listEvents({ limit: 101 }),
    listEvents({ limit: 0 }),
    listEvents({ limit: 2.5 }),
    listEvents({ to: '2027-03-15T00:00:00-03:00' }),
    listEvents({ to: '2026-11-30T00:00:00-03:00' }),
    listEvents({ from: '2026-12-01' }),
    listEvents({ from: 'tomorrow' }),
    listEvents({ calendarIds: 'work' }),
    listEvents({ calendarIds: Array.from({ length: 101 }, (_, index) => String(index)) }),
    call({ app: 'calendar', op: 'list_events', args: { from: '2026-12-01T00:00:00Z' } }),
    call({ app: 'calendar', op: 'list_events', args: [] }),
    call({
      app: 'calendar',
      op: 'create_event',
      args: { title: ' ', start: '2026-12-01T10:00:00Z', end: '2026-12-01T11:00:00Z' },
    }),
    call({
      app: 'calendar',
      op: 'create_event',
      args: { title: 'x', start: '2026-12-01T10:00:00Z', end: '2026-12-01T09:00:00Z' },
    }),
    call({
      app: 'calendar',
      op: 'update_event',
      args: { id: 'e1', expected: { start: '2026-12-01T10:00:00Z', title: 'x' } },
    }),
    call({ app: 'calendar', op: 'delete_event', args: { id: 'e1' } }),
    call({ app: 'calendar', op: 'delete_event', args: { id: 'e1', expected: 'x' } }),
    call({ app: 'reminders', op: 'create_reminder', args: { title: 'x', priority: 10 } }),
    call({
      app: 'reminders',
      op: 'update_reminder',
      args: { id: 'r1', expected: { title: 'x' }, completed: 'yes' },
    }),
    ...['notes', 'birthday', 'addresses', 'imageData'].map((field) =>
      call({ app: 'contacts', op: 'search_contacts', args: { query: 'Ana', fields: [field] } }),
    ),
    call({ app: 'contacts', op: 'search_contacts', args: { query: 'Ana', fields: 'phones' } }),
    call({ app: 'contacts', op: 'search_contacts', args: { query: 'Ana', limit: 101 } }),
    call({ app: 'contacts', op: 'search_contacts', args: { query: ' ' } }),
    ...['a', ' a ', 'é', '👍'].map((query) =>
      call({ app: 'contacts', op: 'search_contacts', args: { query } }),
    ),
    call({ app: 'contacts', op: 'search_contacts', args: {} }),
    call({ app: 'notes', op: 'read_note', args: { id: 'x'.repeat(600) } }),
    ...['a', ' a ', 'é', '👍'].map((query) =>
      call({ app: 'notes', op: 'search_notes', args: { query } }),
    ),
    call({ app: 'notes', op: 'search_notes', args: {} }),
  ]

  for (const raw of cases) assert.equal(errorCode(await answerCall(raw, value)), 'invalid', raw)
  assert.equal(calls.length, 0)
})

test('a contact or note search of two characters or more reaches the helper', async () => {
  const { value, calls } = deps()

  for (const [app, op] of [
    ['contacts', 'search_contacts'],
    ['notes', 'search_notes'],
  ])
    for (const query of ['Al', ' Al ', '李明'])
      await answerCall(call({ app, op, args: { query } }), value)
  assert.deepEqual(
    calls.map((asked) => asked.args.query),
    ['Al', ' Al ', '李明', 'Al', ' Al ', '李明'],
  )
})

test('a note is never changed or deleted: append_note and delete_note answer unsupported', async () => {
  const { value, calls } = deps()
  const expected = { title: 'Mercado', modified: '2026-12-01T10:00:00-03:00' }

  for (const [op, args] of [
    ['append_note', { idempotencyKey: 'w_append0001', id: 'n1', expected, text: 'pão' }],
    ['delete_note', { idempotencyKey: 'w_delete0001', id: 'n1', expected }],
  ] as const)
    assert.equal(
      errorCode(await answerCall(call({ app: 'notes', op, args }), value)),
      'unsupported',
    )
  assert.equal(calls.length, 0)
})

test('the helper gets only the fields the operation names, texts cut and the default limit set', async () => {
  const { value, calls } = deps()

  await answerCall(listEvents({ query: 'dentist', script: 'do shell script "x"', extra: 1 }), value)
  await answerCall(
    call({
      app: 'calendar',
      op: 'create_event',
      args: {
        idempotencyKey: 'w_create0001',
        title: 'x',
        start: '2026-12-01T10:00:00Z',
        end: '2026-12-01T11:00:00.000Z',
        notes: 'n'.repeat(MAX_TEXT + 10),
      },
    }),
    value,
  )
  await answerCall(
    call({
      app: 'contacts',
      op: 'search_contacts',
      args: { query: 'Ana', fields: ['emails', 'emails'] },
    }),
    value,
  )

  assert.deepEqual(calls[0], {
    app: 'calendar',
    op: 'list_events',
    args: {
      from: '2026-12-01T00:00:00-03:00',
      to: '2026-12-08T00:00:00-03:00',
      query: 'dentist',
      limit: 20,
    },
  })
  assert.equal((calls[1]?.args.notes as string).length, MAX_TEXT)
  assert.deepEqual(calls[2]?.args, { query: 'Ana', fields: ['emails'], limit: 20 })
})

test('status asks the helper for every app at once', async () => {
  const { value, calls } = deps({ ok: true, data: { apps: { calendar: 'authorized' } } })

  assert.deepEqual(await answerCall(call({ op: 'status' }), value), {
    t: 'result',
    v: 1,
    id: 'c1',
    ok: true,
    data: { apps: { calendar: 'authorized' } },
  })
  assert.equal(errorCode(await answerCall(call({ app: 'notes', op: 'status' }), value)), 'ok')
  assert.equal(
    errorCode(await answerCall(call({ app: 'mail', op: 'status' }), value)),
    'unsupported',
  )
  assert.deepEqual(calls, [
    { app: 'all', op: 'status', args: {} },
    { app: 'all', op: 'status', args: {} },
  ])
})

test("the helper's answer is passed on: data, a known error, or failed for anything else", async () => {
  const data = { events: [{ id: 'e1', title: 'Synthetic' }], truncated: false }

  assert.deepEqual(await answerCall(listEvents({}), deps({ ok: true, data }).value), {
    t: 'result',
    v: 1,
    id: 'c1',
    ok: true,
    data,
  })
  assert.deepEqual(
    await answerCall(
      listEvents({}),
      deps({ ok: false, error: { code: 'not_authorized', message: 'no' } }).value,
    ),
    { t: 'result', v: 1, id: 'c1', ok: false, error: { code: 'not_authorized', message: 'no' } },
  )
  for (const answer of [{ ok: false, error: { code: 'exploded' } }, 'text', null, { ok: 'yes' }])
    assert.equal(errorCode(await answerCall(listEvents({}), deps(answer).value)), 'failed')
})

test('a helper that throws or crashes answers failed', async () => {
  const thrower: DeviceAppsDeps = {
    unsupported: () => unsupportedReason(mac),
    writes: createWriteLedger(),
    run: () => Promise.reject(new Error('boom with personal data')),
  }
  const result = await answerCall(listEvents({}), thrower)

  assert.equal(errorCode(result), 'failed')
  assert.doesNotMatch(JSON.stringify(result), /personal/u)
})

test('another system, or a Mac before macOS 14, answers unsupported without running the helper', async () => {
  for (const platform of [
    { platform: 'linux' as const, darwinMajor: 0 },
    { platform: 'win32' as const, darwinMajor: 0 },
    { platform: 'darwin' as const, darwinMajor: 22 },
  ]) {
    const { value, calls } = deps()
    const stream = deviceAppsStreams('/bundle', () => platform, value.run).connectDeviceApps()
    const sent: { ok: boolean; error?: { code: string } }[] = []

    stream.addEventListener('message', (event) => sent.push(JSON.parse(String(event.data))))
    await tick()
    stream.send(call({ app: 'calendar', op: 'list_calendars' }))
    await tick()
    assert.equal(sent[0]?.error?.code, 'unsupported')
    assert.equal(calls.length, 0)
    assert.equal(
      await requestDeviceAppAccess('/bundle', 'calendar', () => platform, value.run),
      'unsupported',
    )
  }
})

test('the stream answers one call with one result and closes', async () => {
  const { value, calls } = deps({ ok: true, data: { calendars: [] } })
  const stream = new DeviceAppsStream(value)
  const sent: unknown[] = []
  let opened = false
  let closed = false

  stream.addEventListener('open', () => {
    opened = true
  })
  stream.addEventListener('message', (event) => sent.push(JSON.parse(String(event.data))))
  stream.addEventListener('close', () => {
    closed = true
  })
  await tick()
  stream.send(call({ app: 'calendar', op: 'list_calendars' }))
  stream.send(call({ app: 'calendar', op: 'list_calendars' }))
  await tick()

  assert.equal(opened, true)
  assert.equal(calls.length, 1)
  assert.deepEqual(sent, [{ t: 'result', v: 1, id: 'c1', ok: true, data: { calendars: [] } }])
  assert.equal(closed, true)
})

test('too many calls at once answer busy', async () => {
  let release: (() => void) | undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const slow: DeviceAppsDeps = {
    unsupported: () => unsupportedReason(mac),
    writes: createWriteLedger(),
    maxRunning: 1,
    run: async () => {
      await held

      return { ok: true, data: {} }
    },
  }
  const first = answerCall(call({ app: 'calendar', op: 'list_calendars' }), slow)

  assert.equal(
    errorCode(await answerCall(call({ app: 'calendar', op: 'list_calendars' }), slow)),
    'busy',
  )
  release?.()
  assert.equal(errorCode(await first), 'ok')
})

test('new notes are created one at a time, and a read does not wait for them', async () => {
  const order: string[] = []
  const releases: (() => void)[] = []
  const queued: DeviceAppsDeps = {
    unsupported: () => unsupportedReason(mac),
    writes: createWriteLedger(),
    run: async (request) => {
      order.push(`start ${request.op}`)
      if (request.op !== 'search_notes')
        await new Promise<void>((resolve) => releases.push(resolve))
      order.push(`end ${request.op}`)

      return request.args.title === 'Feira'
        ? { ok: false, error: { code: 'not_authorized', message: 'x' } }
        : { ok: true, data: {} }
    },
  }
  const create = (key: string, title: string) =>
    answerCall(
      call({
        app: 'notes',
        op: 'create_note',
        args: { idempotencyKey: key, title, text: 'leite' },
      }),
      queued,
    )
  const first = create('w_create0001', 'Feira')
  const second = create('w_create0002', 'Mercado')
  const search = answerCall(
    call({ app: 'notes', op: 'search_notes', args: { query: 'Mercado' } }),
    queued,
  )

  assert.equal(errorCode(await search), 'ok')
  await tick()
  assert.deepEqual([...order].sort(), [
    'end search_notes',
    'start create_note',
    'start search_notes',
  ])
  releases.shift()?.()
  assert.equal(errorCode(await first), 'not_authorized')
  await tick()
  assert.deepEqual(order.slice(3), ['end create_note', 'start create_note'])
  releases.shift()?.()
  assert.equal(errorCode(await second), 'ok')
})

test('request_access runs only through Desktop, for the apps that have a system prompt', async () => {
  const { value, calls } = deps({ ok: true, data: { status: 'authorized' } })

  assert.equal(
    await requestDeviceAppAccess('/bundle', 'contacts', () => mac, value.run),
    'authorized',
  )
  assert.equal(
    await requestDeviceAppAccess('/bundle', 'location' as 'contacts', () => mac, value.run),
    'unsupported',
  )
  assert.deepEqual(calls, [{ app: 'contacts', op: 'request_access', args: {} }])
})

test(
  'runHelper writes the request on stdin and reads one JSON answer, and fails on a crash or a hang',
  { skip: process.platform === 'win32' },
  async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'device-apps-'))
    const fake = (name: string, body: string) => {
      const file = path.join(dir, name)

      writeFileSync(file, `#!/bin/sh\n${body}\n`)
      chmodSync(file, 0o755)

      return file
    }
    const request: HelperRequest = { app: 'calendar', op: 'list_calendars', args: {} }
    const echo = fake('echo', 'read line; printf \'{"ok":true,"data":{"got":%s}}\' "$line"')

    assert.deepEqual(await runHelper(echo, request), { ok: true, data: { got: request } })
    await assert.rejects(runHelper(fake('crash', 'echo partial; exit 3'), request), {
      code: 'failed',
    })
    await assert.rejects(runHelper(fake('hang', 'exec sleep 5'), request, 100), { code: 'failed' })
    await assert.rejects(runHelper(path.join(dir, 'missing'), request), { code: 'failed' })
  },
)

test('the tunnel routes a deviceApps stream to its connector, and a build without one refuses it', () => {
  const base = { connectBackend: () => null, connectRuntime: () => null, status: () => ({}) }
  const served = {
    ...base,
    ...deviceAppsStreams('/bundle', () => mac),
  } as unknown as TunnelClientDeps

  assert.ok(connectLocalStream(served, 'deviceApps') instanceof DeviceAppsStream)
  assert.equal(connectLocalStream(base as unknown as TunnelClientDeps, 'deviceApps'), undefined)
})

test("Desktop's screen reads what macOS allows with status, never request_access", async () => {
  const { value, calls } = deps({
    ok: true,
    data: {
      apps: {
        calendar: 'authorized',
        reminders: 'odd',
        contacts: 'denied',
        notes: 'unsupported',
      },
    },
  })

  assert.deepEqual(await readDeviceAppsAccess('/bundle', () => mac, value.run), {
    calendar: 'authorized',
    contacts: 'denied',
    notes: 'unsupported',
  })
  assert.deepEqual(calls, [{ app: 'all', op: 'status', args: {} }])
  assert.equal(
    await readDeviceAppsAccess('/bundle', () => ({ platform: 'linux', darwinMajor: 0 }), value.run),
    null,
  )
  assert.equal(calls.length, 1)
})

test('a failed local status lookup is not a verdict that apps are unsupported', async () => {
  const { value } = deps({ ok: false })

  await assert.rejects(readDeviceAppsAccess('/bundle', () => mac, value.run))
})
