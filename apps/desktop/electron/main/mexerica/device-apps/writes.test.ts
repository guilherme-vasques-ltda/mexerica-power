import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { unsupportedReason } from './index.ts'
import { answerCall } from './stream.ts'
import { createWriteLedger, fileStore, memoryStore } from './writes.ts'

import type { DeviceAppsResult, HelperRequest } from './protocol.ts'
import type { DeviceAppsDeps } from './stream.ts'

const mac = { platform: 'darwin' as const, darwinMajor: 24 }
const READ = { start: '2026-12-08T10:00:00Z', title: 'Dentist', modified: '2026-12-05T12:00:00Z' }

function deps(run: (request: HelperRequest) => Promise<unknown>) {
  const calls: HelperRequest[] = []
  const value: DeviceAppsDeps = {
    unsupported: () => unsupportedReason(mac),
    writes: createWriteLedger(),
    run: (request) => {
      calls.push(request)

      return run(request)
    },
  }

  return { value, calls }
}

const call = (id: string, app: string, op: string, args: Record<string, unknown>) =>
  JSON.stringify({ t: 'call', v: app === 'notes' ? 3 : 1, id, app, op, args })

const create = (id: string) =>
  call(id, 'calendar', 'create_event', {
    idempotencyKey: 'w_same000001',
    title: 'x',
    start: '2026-12-01T10:00:00Z',
    end: '2026-12-01T11:00:00Z',
  })
const remove = (id: string) =>
  call(id, 'calendar', 'delete_event', {
    idempotencyKey: 'w_lost000001',
    id: 'e1',
    expected: READ,
  })

const code = (result: Awaited<ReturnType<typeof answerCall>>) =>
  result.ok ? 'ok' : result.error.code

test('every Calendar and Reminders write needs its key and, to change, the version it read', async () => {
  const { value, calls } = deps(() => Promise.resolve({ ok: true, data: {} }))
  const event = { title: 'x', start: '2026-12-01T10:00:00Z', end: '2026-12-01T11:00:00Z' }
  const refused = [
    call('c1', 'calendar', 'create_event', event),
    call('c2', 'calendar', 'create_event', { ...event, idempotencyKey: 'bad key!' }),
    call('c3', 'reminders', 'create_reminder', { title: 'x' }),
    call('c4', 'calendar', 'delete_event', {
      idempotencyKey: 'w_delete0001',
      id: 'e1',
      expected: { start: READ.start, title: READ.title },
    }),
    call('c5', 'reminders', 'update_reminder', {
      idempotencyKey: 'w_update0001',
      id: 'r1',
      expected: { title: 'x' },
      completed: true,
    }),
  ]

  for (const raw of refused) assert.equal(code(await answerCall(raw, value)), 'invalid', raw)
  assert.equal(calls.length, 0)
})

test('complete and undo are changes like any other; a series field never reaches the helper', async () => {
  const { value, calls } = deps(() => Promise.resolve({ ok: true, data: {} }))
  const reminder = { id: 'r1', expected: { title: 'Pay', modified: READ.modified } }

  await answerCall(
    call('c1', 'reminders', 'update_reminder', {
      ...reminder,
      idempotencyKey: 'w_complete01',
      completed: true,
    }),
    value,
  )
  await answerCall(
    call('c2', 'reminders', 'update_reminder', {
      ...reminder,
      idempotencyKey: 'w_undo000001',
      completed: false,
    }),
    value,
  )
  await answerCall(
    call('c3', 'calendar', 'update_event', {
      idempotencyKey: 'w_series0001',
      id: 'e1',
      expected: READ,
      title: 'Dentist (moved)',
      span: 'futureEvents',
      recurrence: 'weekly',
    }),
    value,
  )

  assert.deepEqual(
    calls.map((c) => c.args.completed),
    [true, false, undefined],
  )
  assert.deepEqual(calls[2]?.args, { id: 'e1', expected: READ, title: 'Dentist (moved)' })
  assert.ok(calls.every((c) => !('idempotencyKey' in c.args)))
})

test('the same key again gets the first answer and never writes twice', async () => {
  const { value, calls } = deps(() => Promise.resolve({ ok: true, data: { event: { id: 'e9' } } }))
  const first = await answerCall(create('c1'), value)
  const again = await answerCall(create('c2'), value)

  assert.equal(calls.length, 1)
  assert.deepEqual(first, { t: 'result', v: 1, id: 'c1', ok: true, data: { event: { id: 'e9' } } })
  assert.deepEqual(again, {
    t: 'result',
    v: 1,
    id: 'c2',
    ok: true,
    data: { event: { id: 'e9' }, repeated: true },
  })
})

test('the same key twice at once: the second is busy and the helper runs once', async () => {
  const saved = { ok: true, data: { event: { id: 'e9' } } }
  const { value, calls } = deps(
    () => new Promise((resolve) => setTimeout(() => resolve(saved), 20)),
  )
  const first = answerCall(create('c1'), value)
  const second = await answerCall(create('c2'), value)

  assert.equal(code(second), 'busy')
  assert.equal(code(await first), 'ok')
  assert.equal(calls.length, 1)
})

test('a calendar, list or Notes folder not released is not kept: once released, the same key runs', async () => {
  for (const reason of ['calendar_not_released', 'list_not_released', 'folder_not_released']) {
    let released = false
    const { value, calls } = deps(() =>
      Promise.resolve(
        released
          ? { ok: true, data: { event: { id: 'e9' } } }
          : { ok: false, error: { code: 'unsupported', message: `${reason}: not for Bots` } },
      ),
    )
    const refused = await answerCall(create('c1'), value)

    released = true
    const again = await answerCall(create('c2'), value)

    assert.equal(code(refused), 'unsupported')
    assert.deepEqual(again, {
      t: 'result',
      v: 1,
      id: 'c2',
      ok: true,
      data: { event: { id: 'e9' } },
    })
    assert.equal(calls.length, 2)
  }
  const other = deps(() =>
    Promise.resolve({ ok: false, error: { code: 'unsupported', message: 'a repeating reminder' } }),
  )

  await answerCall(create('c1'), other.value)
  assert.equal(code(await answerCall(create('c2'), other.value)), 'unsupported')
  assert.equal(other.calls.length, 1)
})

test('the oldest answered keys make room; an unknown outcome is kept for its whole day', async () => {
  let at = 0
  const ledger = createWriteLedger(memoryStore(), () => at)
  let runs = 0
  const ask = (key: string, outcome: 'ok' | 'lost' = 'ok') =>
    ledger.run('c', { app: 'calendar', op: 'create_event', args: { idempotencyKey: key } }, () => {
      runs += 1

      return outcome === 'ok'
        ? Promise.resolve({ t: 'result', v: 1, id: 'c', ok: true, data: {} })
        : Promise.reject(new Error('the helper was killed'))
    })

  await ask('w_unknown001', 'lost')
  for (let index = 0; index < 1002; index++) await ask(`w_done${String(index).padStart(6, '0')}`)
  runs = 0
  assert.equal(code(await ask('w_unknown001')), 'unconfirmed')
  assert.equal(code(await ask('w_done000999')), 'ok')
  assert.equal(runs, 0)
  await ask('w_done000000')
  assert.equal(runs, 1)
  at = 24 * 60 * 60 * 1000 + 1
  await ask('w_other00001')
  assert.equal(code(await ask('w_unknown001')), 'ok')
  assert.equal(runs, 3)
})

test('a write whose helper never answered is unconfirmed, and its key is never run again', async () => {
  const { value, calls } = deps(() => Promise.reject(new Error('the helper was killed')))

  assert.equal(code(await answerCall(remove('c1'), value)), 'unconfirmed')
  assert.equal(code(await answerCall(remove('c2'), value)), 'unconfirmed')
  assert.equal(calls.length, 1)
})

test('a conflict from the device is passed on, and a read is never held as a write', async () => {
  const conflict = { ok: false, error: { code: 'conflict', message: 'the item changed' } }
  const { value, calls } = deps(() => Promise.resolve(conflict))
  const change = call('c1', 'calendar', 'update_event', {
    idempotencyKey: 'w_changed001',
    id: 'e1',
    expected: READ,
    title: 'y',
  })

  assert.equal(code(await answerCall(change, value)), 'conflict')
  const list = call('c2', 'calendar', 'list_calendars', {})

  await answerCall(list, value)
  await answerCall(list, value)
  assert.equal(calls.length, 3)
})

const NOTE_READ = { title: 'Mercado', modified: '2026-12-05T12:00:00.000-03:00' }
const note = (id: string, op: string, args: Record<string, unknown>) =>
  call(id, 'notes', op, { idempotencyKey: `w_${op}_0001`, ...args })
const newNote = (id: string) => note(id, 'create_note', { title: 'Mercado', text: 'leite' })
const appendNote = (id: string) =>
  note(id, 'append_note', { id: 'n1', expected: NOTE_READ, text: 'pão' })
const deleteNote = (id: string) => note(id, 'delete_note', { id: 'n1', expected: NOTE_READ })

test('every Notes write needs its key and, to change or delete, the title and version it read', async () => {
  const { value, calls } = deps(() => Promise.resolve({ ok: true, data: {} }))
  const refused = [
    call('c1', 'notes', 'create_note', { title: 'Mercado', text: 'leite' }),
    call('c2', 'notes', 'append_note', { id: 'n1', expected: NOTE_READ, text: 'pão' }),
    call('c3', 'notes', 'delete_note', { id: 'n1', expected: NOTE_READ }),
    note('c4', 'append_note', {
      id: 'n1',
      expected: { modified: NOTE_READ.modified },
      text: 'pão',
    }),
    note('c5', 'delete_note', { id: 'n1', expected: { title: 'Mercado' } }),
    note('c6', 'append_note', { id: 'n1', expected: NOTE_READ, text: ' ' }),
    note('c7', 'create_note', { title: 'Mercado', text: 'leite', folderId: '' }),
  ]

  for (const raw of refused) assert.equal(code(await answerCall(raw, value)), 'invalid', raw)
  assert.equal(calls.length, 0)
})

test('a Notes write runs once by its key; one whose outcome is unknown never runs again', async () => {
  const outcomes: Record<string, () => Promise<unknown>> = {
    create_note: () => Promise.resolve({ ok: true, data: { note: { id: 'n9' } } }),
    append_note: () =>
      Promise.resolve({ ok: false, error: { code: 'unconfirmed', message: 'Notes timed out' } }),
    delete_note: () => Promise.reject(new Error('the helper hung')),
  }
  const { value, calls } = deps((request) => outcomes[request.op]())

  assert.equal(code(await answerCall(newNote('c1'), value)), 'ok')
  assert.deepEqual(await answerCall(newNote('c2'), value), {
    t: 'result',
    v: 1,
    id: 'c2',
    ok: true,
    data: { note: { id: 'n9' }, repeated: true },
  })
  for (const ask of [appendNote, deleteNote]) {
    assert.equal(code(await answerCall(ask('c3'), value)), 'unconfirmed')
    assert.equal(code(await answerCall(ask('c4'), value)), 'unconfirmed')
  }
  assert.deepEqual(
    calls.map((request) => request.op),
    ['create_note', 'append_note', 'delete_note'],
  )
  assert.ok(calls.every((request) => request.args.idempotencyKey === undefined))
  assert.deepEqual(calls[1]?.args, { id: 'n1', expected: NOTE_READ, text: 'pão' })
})

const pay = (key: string): HelperRequest => ({
  app: 'reminders',
  op: 'create_reminder',
  args: { idempotencyKey: key, title: 'Pagar a conta da Ana' },
})
const saved: DeviceAppsResult = {
  t: 'result',
  v: 1,
  id: 'c1',
  ok: true,
  data: { reminder: { id: 'r1', title: 'Pagar a conta da Ana' } },
}

test('after a restart, a key reserved but never answered is unconfirmed and never runs again', async () => {
  const store = memoryStore()
  let runs = 0

  void createWriteLedger(store).run('c1', pay('w_killed0001'), () => {
    runs += 1

    return new Promise(() => null)
  })
  const restarted = createWriteLedger(store)
  const again = await restarted.run('c2', pay('w_killed0001'), () => {
    runs += 1

    return Promise.resolve(saved)
  })

  assert.equal(code(again), 'unconfirmed')
  assert.equal(runs, 1)
})

test('after a restart, an answered key is unconfirmed too: its answer was never kept', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'device-app-writes-'))
  const file = path.join(dir, 'writes.json')
  let runs = 0
  const execute = () => {
    runs += 1

    return Promise.resolve(saved)
  }

  assert.equal(
    code(await createWriteLedger(fileStore(file)).run('c1', pay('w_answer0001'), execute)),
    'ok',
  )
  const kept = readFileSync(file, 'utf8')
  const records = Object.entries(JSON.parse(kept) as Record<string, { state: string }>)

  assert.equal(records.length, 1)
  assert.match(records[0]?.[0] ?? '', /^[0-9a-f]{64}$/u)
  assert.equal(records[0]?.[1].state, 'answered')
  assert.doesNotMatch(kept, /w_answer0001|Pagar|r1/u)
  assert.deepEqual(readdirSync(dir), ['writes.json'])
  const restarted = createWriteLedger(fileStore(file))

  assert.equal(code(await restarted.run('c2', pay('w_answer0001'), execute)), 'unconfirmed')
  assert.equal(runs, 1)
})

test('a write whose key cannot be noted first never runs, and nothing was changed', async () => {
  let runs = 0
  const broken = {
    load: () => ({}),
    save: () => {
      throw new Error('disk full')
    },
  }
  const result = await createWriteLedger(broken).run('c1', pay('w_nodisk0001'), () => {
    runs += 1

    return Promise.resolve(saved)
  })

  assert.equal(code(result), 'failed')
  assert.equal(runs, 0)
})
