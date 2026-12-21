import assert from 'node:assert/strict'
import test from 'node:test'

import { bridgeRequest } from '../../../shared/mexerica/bot-bridge.ts'
import { readCapabilities } from '../../../shared/mexerica/bot-bridge-capabilities.ts'

const team = '0'.repeat(24)
const revision = '669f949f-3ac6-4a53-a6e7-537a09eefd1c'

test('the personal Capy panel requires an explicit server contract', () => {
  assert.equal(readCapabilities({ agents: ['capy'] }).personalCapy, undefined)
  assert.equal(readCapabilities({ personalCapy: true }).personalCapy, undefined)
  assert.equal(readCapabilities({ personalCapy: 1 }).personalCapy, 1)
})

test('personal routes carry only scoped operation fields and never allow a write to Capy', () => {
  const history = { kind: 'capy-history', captain: 'jam_fiction', revision }
  assert.deepEqual(
    bridgeRequest(team, { ...history, key: 'not-forwarded', host: 'not-forwarded' }).body,
    history,
  )
  assert.throws(() => bridgeRequest(team, { ...history, captain: '../other' }))
  assert.throws(() => bridgeRequest(team, { ...history, kind: 'capy-send' }))
  assert.throws(() => bridgeRequest(team, { ...history, revision: undefined }))
  assert.throws(() => bridgeRequest(team, { ...history, after: 'not a cursor' }))
})
