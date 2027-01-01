import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { bundledCli, bundledFirst } from '../local-runtime/agent-cli-find.ts'

import { createPiSwitch } from './pi-switch.ts'

const idle = async () => false

afterEach(() => {
  delete bundledCli.pi
  bundledFirst.pi = false
})

function setup() {
  const done: string[] = []
  const pi = createPiSwitch(
    () => ({
      offerPi: async () => void done.push('offer'),
      refresh: async (restart, providers) =>
        void done.push(`look ${String(restart)} ${providers[0]}`),
    }),
    () => done.push('changed'),
    1,
  )

  pi.signedIn('alice')

  return { pi, done }
}

test('a server that says no, or nothing, changes nothing', async () => {
  const { pi, done } = setup()

  await pi.follow(false, idle)
  assert.deepEqual([pi.on(), pi.relays(), done], [false, false, []])
})

test('on and off again, each once however often it is said', async () => {
  const { pi, done } = setup()

  await pi.follow(true, idle)
  await pi.follow(true, idle)
  assert.deepEqual(done, ['changed', 'offer', 'look false pi'])
  assert.deepEqual([pi.on(), pi.relays(), bundledFirst.pi], [true, true, true])
  await pi.follow(false, idle)
  assert.deepEqual(done.slice(3), ['changed', 'look false pi'])
  assert.deepEqual([pi.on(), bundledFirst.pi], [false, false])
})

test('off, a computer with conversations on it still lists their Pi', async () => {
  const { pi } = setup()

  bundledCli.pi = '/app/pi'
  await pi.follow(true, idle)
  await pi.follow(false, idle)
  assert.deepEqual([pi.on(), pi.relays()], [false, true])
})

test('its program changes only once the turn ends, and a later answer wins', async () => {
  const { pi, done } = setup()
  let asked = 0

  await pi.follow(true, async () => ++asked < 3)
  assert.deepEqual([asked, done.at(-1)], [3, 'look false pi'])
  const off = pi.follow(false, async () => true)

  await pi.follow(true, idle)
  await off
  assert.equal(bundledFirst.pi, true)
})

test('another account starts from nothing said', async () => {
  const { pi } = setup()

  await pi.follow(true, idle)
  pi.signedIn('alice')
  assert.equal(pi.on(), true)
  pi.signedIn('bob')
  assert.deepEqual([pi.on(), bundledFirst.pi], [false, false])
})
