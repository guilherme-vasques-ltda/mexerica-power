// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { setVolume } from './volume.ts'

test('each action runs one fixed script, and a refusal is not taken as done', async () => {
  const ran: string[] = []

  for (const action of ['up', 'down', 'mute', 'unmute'] as const)
    assert.equal(await setVolume(action, async (script) => void ran.push(script)), true)
  assert.match(ran[0]!, /now \+ \(12\)/)
  assert.match(ran[1]!, /now \+ \(-12\)/)
  assert.deepEqual(ran.slice(2), [
    'set volume with output muted',
    'set volume without output muted',
  ])
  assert.equal(await setVolume('up', () => Promise.reject(new Error('no volume'))), false)
})
