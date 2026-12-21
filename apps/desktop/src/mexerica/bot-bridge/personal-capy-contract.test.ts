import assert from 'node:assert/strict'
import test from 'node:test'

import { readCapabilities } from '../../../shared/mexerica/bot-bridge-capabilities.ts'
import { bridgeRequest } from '../../../shared/mexerica/bot-bridge.ts'

import {
  capyConnectionState,
  duringCapyConnectionChange,
  nextCapyPage,
  previousCapyPage,
} from './personal-capy-session.ts'

const team = '0'.repeat(24)
const revision = 'a'.repeat(64)

test('the personal Capy panel requires an explicit server contract', () => {
  assert.equal(readCapabilities({ agents: ['capy'] }).personalCapy, undefined)
  assert.equal(readCapabilities({ personalCapy: true }).personalCapy, undefined)
  assert.equal(readCapabilities({ personalCapy: 1 }).personalCapy, undefined)
  assert.equal(readCapabilities({ personalCapy: 2 }).personalCapy, 2)
})

test('personal routes carry only scoped operation fields and never allow a write to Capy', () => {
  const history = { kind: 'capy-history', captain: 'jam_fiction', revision }

  assert.deepEqual(
    bridgeRequest(team, { ...history, key: 'not-forwarded', host: 'not-forwarded' }).body,
    history,
  )
  assert.throws(() => bridgeRequest(team, { ...history, captain: '../other' }))
  assert.throws(() => bridgeRequest(team, { ...history, kind: 'capy-send' }))
  assert.throws(() => bridgeRequest(team, { ...history, kind: 'capy-crew' }))
  assert.throws(() => bridgeRequest(team, { ...history, kind: 'capy-subagents' }))
  assert.throws(() => bridgeRequest(team, { ...history, kind: 'capy-select' }))
  assert.throws(() =>
    bridgeRequest(team, { kind: 'capy-captains', revision, pinned: Array(11).fill('jam_fiction') }),
  )
  assert.throws(() => bridgeRequest(team, { ...history, revision: undefined }))
  assert.throws(() => bridgeRequest(team, { ...history, after: 'not a cursor' }))
})

test('going back opens the immediately previous cursor and never follows a loop', () => {
  const second = nextCapyPage([undefined], 'event-2')
  const third = nextCapyPage(second, 'event-3')

  assert.deepEqual(previousCapyPage(third), second)
  assert.deepEqual(previousCapyPage(second), [undefined])
  assert.equal(nextCapyPage(third, 'event-2'), third)
})

test('a local connection change invalidates the previous scope before and after the wait', async () => {
  const before = capyConnectionState()
  let release!: () => void
  const waiting = duringCapyConnectionChange(
    () =>
      new Promise<void>((resolve) => {
        release = resolve
      }),
  )

  assert.equal(capyConnectionState().pending, 1)
  assert.notEqual(capyConnectionState().version, before.version)
  release()
  await waiting
  assert.deepEqual(capyConnectionState(), { pending: 0, version: before.version + 2 })
})
