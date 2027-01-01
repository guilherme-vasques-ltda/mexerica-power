import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

import { fakeWindow } from './fake-window.ts'
import { createNumbers } from './session.ts'

import type { AxSnapshot } from '../ax-resolver.ts'
import type { Badge } from './place.ts'

const names = (count: number) => Array.from({ length: count }, (_, at) => `Nome ${String(at)}`)

function setup(first: AxSnapshot = fakeWindow(names(3))) {
  const pressed: string[] = []
  const drawn: (readonly Badge[])[] = []
  const window = { appPid: 1, windowId: 2 }
  const state = { snapshot: first, escape: () => {}, keys: 0 }
  const numbers = createNumbers({
    read: async () => ({ snapshot: state.snapshot, window }),
    draw: (badges) => drawn.push(badges),
    press: async (_, identity) => {
      pressed.push(identity)

      return null
    },
    onEscape(leave) {
      state.escape = leave
      state.keys++

      return () => state.keys--
    },
    stopped: () => false,
    asking: () => false,
    changed: () => {},
    every: 5,
  })
  const onScreen = () => (drawn.at(-1) ?? []).map(({ text }) => text)

  return { numbers, pressed, drawn, state, onScreen }
}

test('one choice presses one control and takes the numbers away', async () => {
  const { numbers, pressed, state, onScreen } = setup()

  await numbers.show()
  assert.deepEqual(onScreen(), ['1', '2', '3'])
  await numbers.choose(2, 'clique no 2')
  assert.equal(pressed.length, 1)
  assert.deepEqual(onScreen(), [])
  assert.equal(numbers.showing(), false)
  assert.equal(state.keys, 0)
  await numbers.choose(1, '1')
  assert.equal(pressed.length, 1)
})

test('a number that is not on screen is told, and nothing is pressed', async () => {
  const { numbers, pressed, onScreen } = setup()

  await numbers.show()
  await numbers.choose(40, 'clique no 40')
  assert.equal(numbers.current()?.state, 'missing')
  assert.deepEqual(onScreen(), ['1', '2', '3'])
  assert.equal(pressed.length, 0)
  numbers.hide()
})

test('thirty at a time', async () => {
  const { numbers, onScreen } = setup(fakeWindow(names(36)))

  await numbers.show()
  assert.equal(onScreen().length, 30)
  assert.equal(numbers.current()?.total, 36)
  numbers.next()
  assert.deepEqual(onScreen(), ['31', '32', '33', '34', '35', '36'])
  numbers.previous()
  assert.equal(onScreen()[0], '1')
  numbers.hide()
})

test('a window that changes loses its numbers until it stops', async () => {
  const { numbers, pressed, state, onScreen } = setup()

  await numbers.show()
  state.snapshot = fakeWindow(names(2))
  await numbers.choose(9, '9')
  await sleep(60)
  assert.equal(numbers.current()?.state, 'renewed')
  assert.deepEqual(onScreen(), ['1', '2'])
  assert.equal(pressed.length, 0)
  numbers.hide()
})

test('Esc takes them away', async () => {
  const { numbers, state, onScreen } = setup()

  await numbers.show()
  state.escape()
  assert.deepEqual(onScreen(), [])
  assert.equal(numbers.current(), null)
})

test('a number said as the window changed does not press what took its place', async () => {
  const { numbers, pressed, state } = setup(fakeWindow(['Ana', 'Bruno']))

  await numbers.show()
  state.snapshot = fakeWindow(['Bruno', 'Carla'])
  await sleep(60)
  await numbers.choose(1, '1')
  assert.equal(pressed.length, 0)
  assert.equal(numbers.current()?.state, 'renewed')
  // Said again, with the new numbers in view, it is about them.
  await numbers.choose(1, '1')
  assert.equal(pressed.length, 1)
})

test('a request made while reconnecting waits for the connection, or says to ask again', async () => {
  const drawn: string[] = []
  let connected = false
  const numbers = createNumbers({
    read: async () => ({
      snapshot: fakeWindow(['Ana']),
      window: { appPid: 1, windowId: 2 },
    }),
    draw: (badges) => drawn.push(...badges.map(({ text }) => text)),
    press: async () => null,
    onEscape: () => () => {},
    stopped: () => false,
    asking: () => false,
    back: async () => connected,
    changed: () => {},
  })

  await numbers.show()
  assert.equal(numbers.current()?.state, 'lost')
  assert.deepEqual(drawn, [])
  connected = true
  await numbers.show()
  assert.deepEqual(drawn, ['1'])
  numbers.hide()
})
