import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  DEFAULT_SLEEP_PREFERENCES,
  parseSleepPreferences,
  RuntimeTaskActivity,
  SleepPrevention,
} from './sleep-prevention.ts'

test('one assertion across concurrent tasks, power changes, sign-out and shutdown', async () => {
  let battery = false
  let signedIn = true
  let turn = false
  let starts = 0
  const stopped: number[] = []
  const activity = new RuntimeTaskActivity(() => {})
  const sleep = new SleepPrevention({
    supported: true,
    onBattery: () => battery,
    signedIn: () => signedIn,
    busy: () => activity.busy(),
    start: () => ++starts,
    stop: (id) => stopped.push(id),
  })

  activity.inTurn = async () => turn
  assert.equal(sleep.state().reason, 'off')
  sleep.configure({ mode: 'tasks', onlyOnAC: true })
  activity.open('a', 'transport')
  activity.open('b', 'control')
  assert.equal(sleep.state().reason, 'idle')
  turn = true
  await activity.refresh()
  activity.open('exec', 'exec')
  assert.equal(sleep.state().active, true)
  assert.equal(sleep.state().active, true)
  assert.equal(starts, 1)
  activity.close('exec')
  assert.equal(sleep.state().active, true)
  battery = true
  assert.equal(sleep.state().reason, 'battery')
  battery = false
  assert.equal(sleep.state().active, true)
  turn = false
  await activity.refresh()
  assert.equal(sleep.state().reason, 'idle')
  sleep.configure({ mode: 'host', onlyOnAC: false })
  battery = true
  assert.equal(sleep.state().active, true)
  signedIn = false
  assert.equal(sleep.state().reason, 'signed-out')
  signedIn = true
  sleep.state()
  sleep.dispose()
  assert.equal(sleep.state().active, false)
  assert.deepEqual(stopped, [1, 2, 3, 4])
})

test('tool streams count while open; idle sockets do not; disconnect keeps the asked turn', async () => {
  const activity = new RuntimeTaskActivity(() => {})

  for (const purpose of ['control', 'file', 'transport']) activity.open(purpose, purpose)
  assert.equal(activity.busy(), false)
  for (const purpose of ['exec', 'cua', 'terminal']) {
    activity.open(purpose, purpose)
    assert.equal(activity.busy(), true)
    activity.close(purpose)
    assert.equal(activity.busy(), false)
  }
  activity.inTurn = async () => true
  assert.equal(await activity.refresh(), true)
  // The tunnel dropping says nothing about the turn (#5543).
  activity.clear()
  assert.equal(activity.busy(), true)
  // An agent that cannot answer counts as idle.
  activity.inTurn = () => Promise.reject(new Error('gone'))
  assert.equal(await activity.refresh(), false)
})

test('preferences validate at the IPC boundary and unsupported systems never start', () => {
  for (const value of [
    null,
    {},
    { mode: 'invalid', onlyOnAC: true },
    { mode: 'host', onlyOnAC: 'yes' },
    { mode: 'host', onlyOnAC: true, keepScreenOn: 'yes' },
  ])
    assert.throws(() => parseSleepPreferences(value))
  assert.deepEqual(parseSleepPreferences(DEFAULT_SLEEP_PREFERENCES), DEFAULT_SLEEP_PREFERENCES)
  assert.deepEqual(parseSleepPreferences({ mode: 'tasks', onlyOnAC: false }), {
    mode: 'tasks',
    onlyOnAC: false,
    keepScreenOn: false,
  })
  const sleep = new SleepPrevention({
    supported: false,
    onBattery: () => false,
    signedIn: () => true,
    busy: () => true,
    start: () => {
      throw new Error('must not start')
    },
    stop: () => {},
  })

  sleep.configure({ mode: 'host', onlyOnAC: false })
  assert.equal(sleep.state().reason, 'unsupported')
})

test('keepScreenOn switches blocker type without leaking or duplicating holds', () => {
  const started: string[] = []
  const stopped: number[] = []
  let nextId = 0
  const sleep = new SleepPrevention({
    supported: true,
    onBattery: () => false,
    signedIn: () => true,
    busy: () => true,
    start: (type) => {
      started.push(type)

      return ++nextId
    },
    stop: (id) => stopped.push(id),
  })

  sleep.configure({ mode: 'host', onlyOnAC: false })
  assert.equal(sleep.state().active, true)
  assert.equal(sleep.state().keepScreenOn, false)
  assert.deepEqual(started, ['prevent-app-suspension'])

  // Turning keepScreenOn on swaps the active assertion cleanly.
  sleep.configure({ mode: 'host', onlyOnAC: false, keepScreenOn: true })
  assert.equal(sleep.state().active, true)
  assert.equal(sleep.state().keepScreenOn, true)
  assert.deepEqual(started, ['prevent-app-suspension', 'prevent-display-sleep'])
  assert.deepEqual(stopped, [1])

  // Repeated state() calls never create duplicate blockers.
  assert.equal(sleep.state().active, true)
  assert.equal(started.length, 2)

  // Turning keepScreenOn back off swaps back to prevent-app-suspension.
  sleep.configure({ mode: 'host', onlyOnAC: false, keepScreenOn: false })
  assert.equal(sleep.state().active, true)
  assert.deepEqual(started, [
    'prevent-app-suspension',
    'prevent-display-sleep',
    'prevent-app-suspension',
  ])
  assert.deepEqual(stopped, [1, 2])

  sleep.dispose()
  assert.deepEqual(stopped, [1, 2, 3])
})

test('activity broadcasts only on busy transitions', async () => {
  let changes = 0
  let turn = false
  const activity = new RuntimeTaskActivity(() => {
    changes += 1
  })

  activity.inTurn = async () => turn
  activity.open('a', 'transport')
  activity.open('control', 'control')
  await activity.refresh()
  assert.equal(changes, 0)
  turn = true
  await activity.refresh()
  assert.equal(changes, 1)
  await activity.refresh()
  activity.open('terminal', 'terminal')
  activity.close('control')
  assert.equal(changes, 1)
  turn = false
  await activity.refresh()
  assert.equal(changes, 1)
  activity.close('terminal')
  assert.equal(changes, 2)
  activity.close('missing')
  activity.clear()
  assert.equal(changes, 2)
  activity.open('exec', 'exec')
  assert.equal(changes, 3)
  activity.clear()
  assert.equal(changes, 4)
})
