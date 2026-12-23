import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pickTip, tipForWait } from './choose.ts'
import { WAITING_TIPS } from './tips.ts'

const none = new Set<string>()

test('only a tip whose feature is here and that was not closed is picked', () => {
  const available = ['copy', 'undo'] as const

  assert.equal(pickTip(WAITING_TIPS, available, none, () => 0)?.id, 'copy')
  assert.equal(pickTip(WAITING_TIPS, available, none, () => 0.99)?.id, 'undo')
  assert.equal(pickTip(WAITING_TIPS, available, new Set(['copy']), () => 0)?.id, 'undo')
  assert.equal(pickTip(WAITING_TIPS, available, new Set(['copy', 'undo'])), undefined)
  assert.equal(pickTip(WAITING_TIPS, [], none), undefined)
})

test('an answer keeps its tip, and closing it brings no other', () => {
  const available = WAITING_TIPS.map((tip) => tip.id)
  const first = tipForWait('turn-1', WAITING_TIPS, available, none)

  assert.ok(first)
  for (let i = 0; i < 20; i++)
    assert.equal(tipForWait('turn-1', WAITING_TIPS, available, none), first)
  assert.equal(tipForWait('turn-1', WAITING_TIPS, available, new Set([first.id])), undefined)
  // A feature that left the conversation takes its tip with it.
  assert.equal(tipForWait('turn-1', WAITING_TIPS, [], none), undefined)
})
