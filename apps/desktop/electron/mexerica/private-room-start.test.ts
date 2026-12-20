import assert from 'node:assert/strict'
import { test } from 'node:test'

import { atlasErrorInfo } from '../atlas/error.ts'

import { startRoom } from './private-room-start.ts'

import type { HostDevice, HostPins } from './private-room-devices.ts'

const hostA: HostDevice = {
  deviceId: 'bot-a',
  name: 'Bot A',
  fingerprint: 'AAAA-BBBB',
  publicKey: 'key-a',
  via: 'computer-link',
}

/** A fake main process: the vault answers `hosts` in order, one per resolution. */
function harness(hosts: HostDevice[], pins: HostPins = {}) {
  const created: HostDevice[] = []
  const saved: HostPins[] = []
  let next = 0

  return {
    created,
    saved,
    deps: {
      resolveHost: async () => hosts[Math.min(next++, hosts.length - 1)] as HostDevice,
      loadPins: async () => pins,
      savePins: async (value: HostPins) => void saved.push(value),
      create: async (host: HostDevice) => {
        created.push(host)

        return { roomId: 'room-1' }
      },
    },
  }
}

const codeOf = async (run: Promise<unknown>) =>
  run.then(
    () => 'ok',
    (error) => atlasErrorInfo(error).code,
  )

test('a first host confirmed as shown gets the room key and is pinned', async () => {
  const { deps, created, saved } = harness([hostA])

  assert.deepEqual(await startRoom(deps, { deviceId: 'bot-a', fingerprint: 'AAAA-BBBB' }), {
    room: 'room-1',
  })
  assert.deepEqual(created, [hostA])
  assert.deepEqual(saved, [{ 'bot-a': { fingerprint: 'AAAA-BBBB', roomIds: ['room-1'] } }])
})

test('a key swapped between showing and confirming gets no room key and no pin', async () => {
  const swapped = { ...hostA, fingerprint: 'EEEE-FFFF', publicKey: 'key-e' }
  const { deps, created, saved } = harness([swapped])

  assert.equal(
    await codeOf(startRoom(deps, { deviceId: 'bot-a', fingerprint: 'AAAA-BBBB' })),
    'private_needs_confirmation',
  )
  assert.deepEqual(created, [])
  assert.deepEqual(saved, [])
})

test('another device swapped in with the shown code still gets nothing', async () => {
  const other = { ...hostA, deviceId: 'bot-z', name: 'Bot A' }
  const { deps, created } = harness([other])

  assert.equal(
    await codeOf(startRoom(deps, { deviceId: 'bot-a', fingerprint: 'AAAA-BBBB' })),
    'private_needs_confirmation',
  )
  assert.deepEqual(created, [])
})

test('a bare yes or a malformed confirmation is not a confirmation', async () => {
  for (const confirmed of [true, 'AAAA-BBBB', { fingerprint: 'AAAA-BBBB' }, null, undefined]) {
    const { deps, created } = harness([hostA])

    assert.equal(await codeOf(startRoom(deps, confirmed)), 'private_needs_confirmation')
    assert.deepEqual(created, [])
  }
})

test('the pinned host with a changed key is blocked, even with a fresh confirmation', async () => {
  const pins = { 'bot-a': { fingerprint: 'AAAA-BBBB', roomIds: ['room-0'] } }
  const swapped = { ...hostA, fingerprint: 'EEEE-FFFF', publicKey: 'key-e' }
  const { deps, created, saved } = harness([swapped], pins)

  assert.equal(
    await codeOf(startRoom(deps, { deviceId: 'bot-a', fingerprint: 'EEEE-FFFF' })),
    'private_host_changed',
  )
  assert.deepEqual(created, [])
  assert.deepEqual(saved, [])
})

test('the pinned host with its pinned key opens with no confirmation', async () => {
  const pins = { 'bot-a': { fingerprint: 'AAAA-BBBB', roomIds: ['room-0'] } }
  const { deps, created } = harness([hostA], pins)

  assert.deepEqual(await startRoom(deps, undefined), { room: 'room-1' })
  assert.deepEqual(created, [hostA])
})

test('the Bot on this computer opens with no confirmation and no pin', async () => {
  const self = { ...hostA, deviceId: 'me', via: 'this-device' as const }
  const { deps, created, saved } = harness([self])

  assert.deepEqual(await startRoom(deps, undefined), { room: 'room-1' })
  assert.deepEqual(created, [self])
  assert.deepEqual(saved, [])
})
