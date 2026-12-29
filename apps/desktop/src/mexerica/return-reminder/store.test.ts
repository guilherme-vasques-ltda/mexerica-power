import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { AWAY_MS } from '../where-you-left-off/rule.ts'

import { leaveReminder, readReminder, removeReminder, saveReminder, takeReminder } from './store.ts'

const scope = { userId: 'u', teamId: 't', sessionId: 's' }
const data = new Map<string, string>()
const turns = new Map<string, Promise<unknown>>()
const store = {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => {
    data.set(key, value)
  },
  removeItem: (key: string) => {
    data.delete(key)
  },
}

beforeEach(() => {
  data.clear()
  turns.clear()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store })
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request<T>(key: string, task: () => Promise<T>) {
        const work = (turns.get(key) ?? Promise.resolve()).then(task)

        turns.set(
          key,
          work.catch(() => {}),
        )

        return work
      },
    },
  })
})

test('only a focused return after leaving and waiting long enough consumes the private note', async () => {
  assert.equal(await saveReminder(scope, 'Check shipping', null, 1000), true)
  assert.equal(await takeReminder(scope, AWAY_MS + 2000, () => true), null)
  await leaveReminder(scope, 999)
  assert.equal(await takeReminder(scope, AWAY_MS + 2000, () => true), null)
  await leaveReminder(scope, 2000)
  assert.equal(await takeReminder(scope, 1500, () => true), null)
  assert.equal(await takeReminder(scope, AWAY_MS + 1999, () => true), null)
  assert.equal(await takeReminder(scope, AWAY_MS + 2000, () => false), null)
  assert.equal((await takeReminder(scope, AWAY_MS + 2000, () => true))?.text, 'Check shipping')
  assert.equal(await takeReminder(scope, AWAY_MS + 3000, () => true), null)
})

test('competing windows only consume the note once and scope by account, team and conversation', async () => {
  await saveReminder(scope, 'Check shipping', null, 1)
  await leaveReminder(scope, 10)
  for (const other of [
    { ...scope, teamId: 'other' },
    { ...scope, userId: 'other' },
    { ...scope, sessionId: 'other' },
  ]) {
    assert.equal(readReminder(other), null)
    assert.equal(await takeReminder(other, AWAY_MS + 10, () => true), null)
  }
  const results = await Promise.all([
    takeReminder(scope, AWAY_MS + 10, () => true),
    takeReminder(scope, AWAY_MS + 10, () => true),
  ])

  assert.equal(results.filter(Boolean).length, 1)
})

test('editing resets the absence and a stale editor cannot remove a newer note', async () => {
  await saveReminder(scope, 'Old note', null, 1)
  await leaveReminder(scope, 2)
  const old = readReminder(scope)!

  assert.equal(await saveReminder(scope, 'Updated note', old.id, 3), true)
  assert.equal(await removeReminder(scope, old.id), false)
  assert.equal(await takeReminder(scope, AWAY_MS + 3, () => true), null)
  const updated = readReminder(scope)!

  assert.equal(updated.text, 'Updated note')
  assert.equal(await removeReminder(scope, updated.id), true)
  assert.equal(readReminder(scope), null)
})

test('storage that silently discards a write does not report a saved reminder', async () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { ...store, setItem: () => {} },
  })
  await assert.rejects(saveReminder(scope, 'Check shipping', null, 1), /storage unavailable/)
})
