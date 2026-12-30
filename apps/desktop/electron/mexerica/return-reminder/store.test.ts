// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

import { RETURN_REMINDER_AWAY_MS as AWAY } from '../../../shared/mexerica/return-reminder.ts'

import { reminderStore } from './store.ts'

const scope = ['u@https://one.invalid', 't', 's'] as const
const onAnotherServer = ['u@https://two.invalid', 't', 's'] as const
const anotherConversation = [scope[0], 't', 'second'] as const
let clock: number
let dir: string
let path: string
let store: ReturnType<typeof reminderStore>

beforeEach(() => {
  clock = 1000
  dir = mkdtempSync(join(tmpdir(), 'return-reminder-'))
  path = join(dir, 'notes.json')
  store = reminderStore(path, () => clock)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test('only the first return after leaving and waiting long enough consumes the note', () => {
  assert.equal(store.save(scope, 'Check shipping', null), true)
  clock += 2 * AWAY
  assert.equal(store.take(scope), null)
  store.leave(scope)
  clock -= 1
  assert.equal(store.take(scope), null)
  clock += AWAY
  assert.equal(store.take(scope), null)
  clock += 1
  assert.equal(store.take(scope)?.text, 'Check shipping')
  assert.equal(store.take(scope), null)
  assert.equal(existsSync(path), false)
})

test('competing windows only consume it once; the account, server, team and conversation match', async () => {
  store.save(scope, 'Check shipping', null)
  store.leave(scope)
  clock += AWAY
  for (const other of [
    onAnotherServer,
    anotherConversation,
    ['other@https://one.invalid', scope[1], scope[2]],
    [scope[0], 'other', scope[2]],
  ] as const) {
    assert.equal(store.read(other), null)
    assert.equal(store.take(other), null)
  }
  const open = async () => store.take(scope)

  assert.equal((await Promise.all([open(), open()])).filter(Boolean).length, 1)
})

test('editing resets the absence, and a stale editor cannot remove a newer note', () => {
  store.save(scope, 'Old note', null)
  store.leave(scope)
  const old = store.read(scope)!

  assert.equal(store.save(scope, 'Updated note', old.id), true)
  assert.equal(store.remove(scope, old.id), false)
  clock += AWAY
  assert.equal(store.take(scope), null)
  const updated = store.read(scope)!

  assert.equal(updated.text, 'Updated note')
  assert.equal(store.remove(scope, updated.id), true)
  assert.equal(store.read(scope), null)
})

test('a failed write does not report a saved reminder', () => {
  mkdirSync(`${path}.new`)
  assert.throws(() => store.save(scope, 'Check shipping', null))
  assert.equal(store.read(scope), null)
})

test('deleting a conversation erases its note, without affecting another scope', () => {
  store.save(scope, 'Local catalog', null)
  store.save(onAnotherServer, 'Remote catalog', null)
  store.save(anotherConversation, 'Other catalog', null)
  assert.deepEqual(store.conversations(scope[0], scope[1]), ['s', 'second'])
  assert.deepEqual(store.conversations(scope[0], 'not-the-team'), [])
  assert.deepEqual(store.conversations(onAnotherServer[0], scope[1]), ['s'])
  store.forgetConversation(scope[0], scope[2], scope[1])

  assert.equal(store.read(scope), null)
  assert.equal(store.save(scope, 'From stale editor', null), false)
  assert.equal(store.read(onAnotherServer)?.text, 'Remote catalog')
  assert.equal(store.read(anotherConversation)?.text, 'Other catalog')
  assert.doesNotMatch(readFileSync(path, 'utf8'), /Local catalog/)
})

test('signing out removes only the departed account, and signing out all removes the file', () => {
  store.save(scope, 'Local catalog', null)
  store.save(onAnotherServer, 'Remote catalog', null)
  assert.equal(statSync(path).mode & 0o077, 0)
  store.forgetAccounts(new Set([onAnotherServer[0]]))
  assert.equal(reminderStore(path).read(scope), null)
  assert.equal(reminderStore(path).read(onAnotherServer)?.text, 'Remote catalog')
  store.forgetAccounts(new Set())
  assert.equal(existsSync(path), false)
})

test('signing out also leaves no bytes from an unreadable record or interrupted write', () => {
  writeFileSync(path, '[ "Local catalog"')
  writeFileSync(`${path}.new`, 'another interrupted note')
  store.forgetAccounts(new Set([onAnotherServer[0]]))
  assert.equal(existsSync(path), false)
  assert.equal(existsSync(`${path}.new`), false)
})
