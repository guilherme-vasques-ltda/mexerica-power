import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { createWriteLedger, fileStore } from './writes.ts'

import type { DeviceAppsResult, HelperRequest } from './protocol.ts'

const pay: HelperRequest = {
  app: 'reminders',
  op: 'create_reminder',
  args: { idempotencyKey: 'w_file000001', title: 'Pagar a conta da Ana' },
}
const saved: DeviceAppsResult = { t: 'result', v: 1, id: 'c1', ok: true, data: {} }

function counted() {
  const runs = { count: 0 }
  const execute = () => {
    runs.count += 1

    return Promise.resolve(saved)
  }

  return { runs, execute }
}

const notRead = (result: DeviceAppsResult) =>
  !result.ok &&
  result.error.code === 'failed' &&
  /could not read .* nothing was changed/u.test(result.error.message)

test('a records file that is there but corrupt runs no write and is left as it was', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'device-app-writes-'))
  const file = path.join(dir, 'writes.json')
  const corrupt = [
    '{"a1": {"state": "answered", "at": 1',
    '[]',
    '"x"',
    '{"a1": {"state": "done", "at": 1}}',
    '{"a1": {"state": "reserved", "at": "yesterday"}}',
  ]

  for (const text of corrupt) {
    writeFileSync(file, text)
    const { runs, execute } = counted()
    const result = await createWriteLedger(fileStore(file)).run('c1', pay, execute)

    assert.ok(notRead(result), text)
    assert.equal(runs.count, 0, text)
    assert.equal(readFileSync(file, 'utf8'), text)
  }
  rmSync(dir, { recursive: true, force: true })
})

test('a records file naming a key by anything but its SHA-256 in hex is unreadable: no write', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'device-app-writes-'))
  const file = path.join(dir, 'writes.json')
  const record = { state: 'answered', at: 1 }
  const unreadable = ['w_file000001', 'a1', 'A'.repeat(64), 'a'.repeat(63), `${'a'.repeat(64)}\n`]

  for (const key of unreadable) {
    const text = JSON.stringify({ [key]: record })

    writeFileSync(file, text)
    const { runs, execute } = counted()
    const result = await createWriteLedger(fileStore(file)).run('c1', pay, execute)

    assert.ok(notRead(result), key)
    assert.equal(runs.count, 0, key)
    assert.equal(readFileSync(file, 'utf8'), text)
  }
  writeFileSync(file, JSON.stringify({ ['0123456789abcdef'.repeat(4)]: record }))
  const { runs, execute } = counted()

  assert.equal((await createWriteLedger(fileStore(file)).run('c1', pay, execute)).ok, true)
  assert.equal(runs.count, 1)
  rmSync(dir, { recursive: true, force: true })
})

test('a records file that cannot be read runs no write; only a missing file is an empty record', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'device-app-writes-'))
  const file = path.join(dir, 'writes.json')

  mkdirSync(file)
  const ledger = createWriteLedger(fileStore(file))
  const { runs, execute } = counted()

  assert.ok(notRead(await ledger.run('c1', pay, execute)))
  assert.equal(runs.count, 0)
  assert.ok(statSync(file).isDirectory())
  rmSync(file, { recursive: true })
  assert.equal((await ledger.run('c2', pay, execute)).ok, true)
  assert.equal(runs.count, 1)
  rmSync(dir, { recursive: true, force: true })
})
