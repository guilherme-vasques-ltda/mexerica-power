// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'

import { watchScreenAway } from './screen-away.ts'

test('a locked or sleeping Mac counts as away until both are over', () => {
  const power = new EventEmitter()
  let changes = 0
  const screen = watchScreenAway(power as never, () => {
    changes++
  })

  assert.equal(screen.away(), false)
  power.emit('suspend')
  power.emit('lock-screen')
  assert.equal(screen.away(), true)
  power.emit('resume')
  assert.equal(screen.away(), true, 'awake, but the screen is still locked')
  power.emit('unlock-screen')
  assert.equal(screen.away(), false)
  assert.equal(changes, 4)
  screen.dispose()
  power.emit('lock-screen')
  assert.equal(changes, 4)
})

test('handing the Mac to another user counts as away until the person is back', () => {
  const power = new EventEmitter()
  const screen = watchScreenAway(power as never, () => {})

  power.emit('user-did-resign-active')
  assert.equal(screen.away(), true)
  power.emit('user-did-become-active')
  assert.equal(screen.away(), false)
})
