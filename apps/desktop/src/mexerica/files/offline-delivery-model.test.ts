import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'

import type {
  DeliveryDraft,
  DeliveryPorts,
  DeliveryScope,
  StoredUpload,
} from './offline-delivery-model.ts'
import type { OfflineAttachment } from './offline-outbox.ts'

const initialScope: DeliveryScope = {
  device: 'fixture-device',
  hub: 'fixture-hub',
  user: 'fixture-account',
  team: 'fixture-team',
}
const file = (path: string, sha256: string): OfflineAttachment => ({
  path,
  uploadId: randomUUID(),
  size: 4,
  mtimeMs: 1,
  sha256: sha256.repeat(64),
})

async function openImplementation() {
  const module = await import('./offline-delivery-model.ts').catch(() => null)

  assert.ok(module, 'offline conversation flow is not available')

  return module
}

function fixture() {
  let now = 1
  let online = false
  let scope = { ...initialScope }
  let capable = true
  let available = true
  let errorOn = ''
  let changed = ''
  let loseMessageAck = false
  const queue = new Map<string, DeliveryDraft>()
  const savedFiles = new Map<string, StoredUpload>()
  const accepted = new Map<string, string>()
  const sends: Parameters<DeliveryPorts['server']['submit']>[1][] = []
  const puts: string[] = []
  const calls: string[] = []
  const ports: DeliveryPorts = {
    now: () => now,
    online: () => online,
    scope: () => scope,
    id: randomUUID,
    store: {
      async create(received, value) {
        if (!available) return false
        assert.deepEqual(received, initialScope)
        queue.set(value.id, structuredClone(value))

        return true
      },
      async list(received) {
        return [...queue.values()]
          .filter((row) =>
            Object.keys(received).every(
              (key) =>
                received[key as keyof DeliveryScope] === row.scope[key as keyof DeliveryScope],
            ),
          )
          .map((item) => structuredClone(item))
      },
      async replace(received, draft, expectedRevision) {
        assert.deepEqual(received, initialScope)
        if (queue.get(draft.id)?.revision !== expectedRevision) return false
        queue.set(draft.id, structuredClone(draft))

        return true
      },
      async remove(received, id, expectedRevision) {
        assert.deepEqual(received, initialScope)

        return queue.get(id)?.revision === expectedRevision && queue.delete(id)
      },
    },
    server: {
      async capabilities() {
        return capable ? { uploads: 1, receipts: 1 } : {}
      },
      async verifyLocal(selection) {
        return selection.path !== changed
      },
      async verifyUpload(_scope, _conversation, selection) {
        calls.push(`verify:${selection.path}`)
        const stored = savedFiles.get(selection.uploadId)

        return stored ? { type: 'confirmed', upload: stored } : { type: 'unknown' }
      },
      async transfer(_scope, _conversation, selection, progress) {
        puts.push(selection.uploadId)
        progress(45)
        const stored = {
          id: `group-${selection.uploadId}`,
          uploadId: selection.uploadId,
          length: selection.size,
          sha256: selection.sha256,
          expiresAt: 10_000,
        }

        savedFiles.set(selection.uploadId, stored)
        progress(100)
        if (selection.path === errorOn) throw new Error('simulated ACK lost')

        return stored
      },
      async receipt(_scope, _conversation, id) {
        calls.push(`receipt:${id}`)
        const token = accepted.get(id)

        return token ? { type: 'accepted', receipt: token } : { type: 'unknown' }
      },
      async submit(_scope, intent) {
        const stable = accepted.get(intent.id)

        if (stable) return { type: 'accepted', receipt: stable }
        sends.push(intent)
        accepted.set(intent.id, `receipt-${intent.id}`)
        if (loseMessageAck) throw new Error('simulated message ACK lost')

        return { type: 'accepted', receipt: `receipt-${intent.id}` }
      },
    },
  }

  return {
    ports,
    puts,
    sends,
    calls,
    queue,
    goOnline: () => {
      online = true
    },
    changeScope: (patch: Partial<DeliveryScope>) => {
      scope = { ...initialScope, ...patch }
    },
    changeFile: (path: string) => {
      changed = path
    },
    failAfterWriting: (path: string) => {
      errorOn = path
    },
    failAfterAccepting: () => {
      loseMessageAck = true
    },
    oldServer: () => {
      capable = false
    },
    unavailable: () => {
      available = false
    },
    expire: () => {
      now = 10_001
    },
  }
}

test('first conversation, two files, two lost receipts and two reloads still deliver exactly once', async () => {
  const { offlineDeliveryModel } = await openImplementation()
  const f = fixture()
  const report = file('report.txt', 'a')
  const table = file('table.txt', 'b')
  const initial = offlineDeliveryModel(f.ports)
  const draft = await initial.queue({ text: 'preserve this', files: [report, table] })

  assert.ok(draft)
  assert.match(draft.conversationId, /^[0-9a-f-]{36}$/u)
  assert.equal(f.puts.length, 0)
  assert.equal(f.sends.length, 0)
  f.goOnline()
  f.failAfterWriting(table.path)
  await initial.flush(draft.id)
  assert.deepEqual(f.puts, [report.uploadId, table.uploadId])
  const saved = f.queue.get(draft.id)

  assert.deepEqual(
    saved?.files.map((row) => row.status),
    ['ready', 'unconfirmed'],
  )
  assert.equal(saved?.text, 'preserve this')
  assert.deepEqual(JSON.stringify(saved).includes('uploadUrl'), false)
  f.failAfterAccepting()
  await offlineDeliveryModel(f.ports).flush(draft.id)
  assert.deepEqual(f.puts, [report.uploadId, table.uploadId])
  assert.deepEqual(f.sends, [
    {
      conversationId: draft.conversationId,
      id: draft.id,
      text: draft.text,
      groups: [`group-${report.uploadId}`, `group-${table.uploadId}`],
    },
  ])
  assert.equal(f.queue.get(draft.id)?.status, 'unconfirmed')
  await offlineDeliveryModel(f.ports).flush(draft.id)
  assert.equal(f.queue.size, 0)
  assert.equal(f.sends.length, 1)
})

test('first conversation keeps explicit execution choices after recarga without storing capabilities', async () => {
  const { offlineDeliveryModel } = await openImplementation()
  const f = fixture()
  const model = offlineDeliveryModel(f.ports)
  const preferences = { runtime: 'codex', model: 'fixture-model', mode: 'auto' as const }
  const untrusted = { ...preferences, credentials: 'fixture-not-persisted' }
  const draft = await model.queue({
    text: 'keep the configured runtime',
    files: [],
    execution: untrusted,
  })

  assert.ok(draft)
  assert.deepEqual(f.queue.get(draft.id)?.execution, preferences)
  f.goOnline()
  await offlineDeliveryModel(f.ports).flush(draft.id)
  assert.deepEqual(f.sends[0]?.execution, preferences)
})

test('scope switches, changed files, expiry and unavailable secure store fail closed', async () => {
  const { offlineDeliveryModel } = await openImplementation()
  const f = fixture()
  const model = offlineDeliveryModel(f.ports)
  const report = file('report.txt', 'a')
  const table = file('table.txt', 'b')
  const draft = await model.queue({ text: 'do not lose', files: [report, table] })

  assert.ok(draft)
  f.goOnline()
  for (const other of [
    { device: 'other' },
    { hub: 'other' },
    { user: 'other' },
    { team: 'other' },
  ]) {
    f.changeScope(other)
    assert.deepEqual(await model.list(), [])
    await model.flush(draft.id)
  }
  assert.equal(f.puts.length, 0)
  f.changeScope({})
  f.changeFile(table.path)
  await model.flush(draft.id)
  assert.deepEqual(f.puts, [report.uploadId])
  assert.equal(f.queue.get(draft.id)?.text, 'do not lose')
  assert.deepEqual(
    f.queue.get(draft.id)?.files.map((row) => row.status),
    ['ready', 'changed'],
  )
  f.expire()
  await model.flush(draft.id)
  assert.equal(f.queue.get(draft.id)?.files[0]?.status, 'expired')
  assert.equal(f.sends.length, 0)
  f.unavailable()
  assert.equal(await model.queue({ text: 'kept in composer', files: [report] }), null)
})

test('legacy server can only check an uncertain message and never uploads a queued attachment', async () => {
  const { offlineDeliveryModel } = await openImplementation()
  const f = fixture()
  const model = offlineDeliveryModel(f.ports)
  const sent = await model.queue({ text: 'first fixture', files: [] })
  const pending = await model.queue({ text: 'other fixture', files: [file('report.txt', 'a')] })

  assert.ok(sent && pending)
  f.failAfterAccepting()
  f.goOnline()
  await model.flush(sent.id)
  f.oldServer()
  await offlineDeliveryModel(f.ports).flush(sent.id)
  assert.equal(f.sends.length, 1)
  assert.equal(f.queue.has(sent.id), false)
  assert.ok(f.calls.includes(`receipt:${sent.id}`))
  await model.flush(pending.id)
  assert.equal(f.puts.length, 0)
  assert.equal(f.sends.length, 1)
  assert.equal(f.queue.get(pending.id)?.text, 'other fixture')
})

test('two windows send one transfer and keep FIFO per conversation, while another conversation progresses', async () => {
  const { offlineDeliveryModel } = await openImplementation()
  const f = fixture()
  const firstWindow = offlineDeliveryModel(f.ports)
  const secondWindow = offlineDeliveryModel(f.ports)
  const report = file('report.txt', 'a')
  const first = await firstWindow.queue({
    conversationId: 'same-chat',
    text: 'first',
    files: [report],
  })
  const second = await secondWindow.queue({
    conversationId: 'same-chat',
    text: 'second',
    files: [],
  })
  const other = await firstWindow.queue({ conversationId: 'other-chat', text: 'other', files: [] })

  assert.ok(first && second && other)
  f.goOnline()
  await secondWindow.flush(second.id)
  assert.equal(f.sends.length, 0)
  await Promise.all([
    firstWindow.flush(first.id),
    secondWindow.flush(first.id),
    secondWindow.flush(other.id),
  ])
  await secondWindow.flush(second.id)

  assert.deepEqual(f.puts, [report.uploadId])
  assert.deepEqual(
    f.sends.filter((row) => row.conversationId === 'same-chat').map((row) => row.text),
    ['first', 'second'],
  )
  assert.equal(f.sends.filter((row) => row.conversationId === 'other-chat').length, 1)
})

test('a waiting item can be removed without making a request to the server', async () => {
  const { offlineDeliveryModel } = await openImplementation()
  const f = fixture()
  const model = offlineDeliveryModel(f.ports)
  const draft = await model.queue({ text: 'cancel locally', files: [file('report.txt', 'a')] })

  assert.ok(draft)
  assert.equal(await model.discard(draft.id), true)
  f.goOnline()
  await model.flush(draft.id)
  assert.equal(f.puts.length, 0)
  assert.equal(f.sends.length, 0)
  assert.deepEqual(await model.list(), [])
})

test('reselecting changed bytes keeps the confirmed sibling and only accepts the original content', async () => {
  const { offlineDeliveryModel } = await openImplementation()
  const f = fixture()
  const model = offlineDeliveryModel(f.ports)
  const report = file('report.txt', 'a')
  const table = file('table.txt', 'b')
  const draft = await model.queue({ text: 'Keep this text', files: [report, table] })

  assert.ok(draft)
  f.changeFile(table.path)
  f.goOnline()
  await model.flush(draft.id)
  assert.equal(await model.reselectFile(draft.id, table.uploadId, file('wrong.txt', 'c')), false)
  const original = file('restored-table.txt', 'b')

  assert.equal(await model.reselectFile(draft.id, table.uploadId, original), true)
  await model.flush(draft.id)
  assert.deepEqual(f.puts, [report.uploadId, original.uploadId])
  assert.deepEqual(f.sends[0]?.groups, [`group-${report.uploadId}`, `group-${original.uploadId}`])
  assert.equal(f.sends[0]?.text, draft.text)
})

test('cancelling a transfer in flight does not invent an absent receipt or repeat its sibling', async () => {
  const { offlineDeliveryModel } = await openImplementation()
  const f = fixture()
  const model = offlineDeliveryModel(f.ports)
  const report = file('report.txt', 'a')
  const table = file('table.txt', 'b')
  const ship = f.ports.server.transfer
  const started = Promise.withResolvers<void>()
  let attempts = 0

  f.ports.server.transfer = async (scope, conversation, picked, progress, signal) => {
    if (picked.uploadId !== table.uploadId)
      return await ship(scope, conversation, picked, progress, signal)
    attempts++
    progress(40)
    started.resolve()
    await new Promise<void>((resolve) =>
      signal.addEventListener('abort', () => resolve(), { once: true }),
    )
    signal.throwIfAborted()
    throw new Error('fixture did not cancel')
  }
  const draft = await model.queue({ text: 'Keep the confirmed file', files: [report, table] })

  assert.ok(draft)
  f.goOnline()
  const flight = model.flush(draft.id)

  await started.promise
  assert.equal(model.cancelFile(draft.id, table.uploadId), true)
  await flight
  const reopened = offlineDeliveryModel(f.ports)

  await reopened.flush(draft.id)
  assert.deepEqual(f.puts, [report.uploadId])
  assert.equal(attempts, 1)
  assert.equal(f.sends.length, 0)
  assert.deepEqual(
    (await reopened.list())[0]?.files.map((file) => file.status),
    ['ready', 'unconfirmed'],
  )
  assert.equal((await reopened.list())[0]?.text, draft.text)
})
