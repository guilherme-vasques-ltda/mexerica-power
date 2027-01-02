import assert from 'node:assert/strict'
import test from 'node:test'

import { chromePageSnapshot } from './chrome-page-snapshot.ts'

import type { AxSnapshot } from './ax-snapshot.ts'
import type { Sample } from './surface-look.ts'

const grant = {
  userId: 'owner',
  deviceId: 'device',
  conversationId: 'chat',
  sessionId: 'session',
  mode: 'act' as const,
  generation: 1,
}
const windowFrame = { x: 0, y: 0, width: 640, height: 480 }
const sample: Sample = {
  windowId: 12,
  appPid: 3,
  appName: 'Chrome',
  bundleId: 'com.google.Chrome',
  windowTitle: 'Fixture',
  identity: 'native-window',
  category: 'ordinary',
  focused: true,
  startTime: 'start-time',
  stepTab: 'tab',
  windowFrame,
}
const state: AxSnapshot = {
  pid: sample.appPid,
  window_id: sample.windowId,
  surfaceIdentity: sample.identity,
  snapshot_id: 'snapshot',
  observedAt: 50,
  frontmost: true,
  windowFrame,
  displayId: '1',
  scale: 1,
  appName: sample.appName,
  windowTitle: sample.windowTitle,
  site: 'https://example.test',
  nodes: [
    { index: 1, parent_index: null, depth: 0, role: 'AXWindow' },
    { index: 2, parent_index: 1, depth: 1, role: 'AXWebArea' },
    { index: 3, parent_index: 2, depth: 2, role: 'AXButton', label: 'Choose', enabled: true },
    {
      index: 4,
      parent_index: 2,
      depth: 2,
      role: 'AXButton',
      label: 'Not in the page',
      enabled: true,
    },
    { index: 5, parent_index: 2, depth: 2, role: 'AXSecureTextField', label: 'Password' },
  ],
}

test('Chrome readings stay on the same source through reobservation without changing fixed lock roles', async () => {
  const request = new AbortController()
  const signal = new AbortController().signal
  const byPerson = {
    messageId: 'human',
    sessionId: grant.sessionId,
    generation: grant.generation,
    signal: request.signal,
  }
  let nativeReads = 0
  let linked = true
  const native = Object.assign(
    async () => {
      nativeReads++

      return state
    },
    { readWhole: () => {} },
  )
  const read = chromePageSnapshot(
    native,
    async () => sample,
    async (seen, _, port) => {
      assert.equal(seen, byPerson)
      const window = await port.front(signal)

      assert.ok(window)
      await port.read(window, signal)

      return {
        status: 'read',
        cut: false,
        controls: [{ role: 'button', name: 'Choose', enabled: true }],
        proof: {
          installation: 'profile',
          tabId: 5,
          windowId: 7,
          documentId: 'page',
          origin: 'https://example.test',
          native: window,
        },
      }
    },
    () => linked,
    () => sample,
  )

  for (let i = 0; i < 2; i++) {
    const result = await read({ grant, target: sample, byPerson }, signal)

    assert.equal(result?.nodes[2]?.enabled, true)
    assert.equal(result?.nodes[3]?.enabled, false)
    assert.deepEqual(result?.nodes[4], state.nodes[4])
  }
  const continued = { ...grant, generation: grant.generation + 1 }

  assert.equal(await read({ grant: continued, target: sample, byPerson }, signal), null)
  linked = false
  assert.equal(await read({ grant, target: sample, byPerson }, signal), null)
  assert.equal(nativeReads, 2)
  assert.equal(await read({ grant, target: sample }, signal), state)
})

test('without a paired extension the snapshot takes the original native path', async () => {
  const signal = new AbortController().signal
  let whole: typeof sample | null = null
  const native = Object.assign(async () => state, {
    readWhole: (target: { appPid: number; windowId: number } | null) => {
      whole = target === sample ? sample : null
    },
  })
  const read = chromePageSnapshot(
    native,
    async () => assert.fail(),
    async () => assert.fail(),
    () => false,
    () => assert.fail(),
  )
  const byPerson = {
    messageId: 'human',
    sessionId: grant.sessionId,
    generation: grant.generation,
    signal,
  }

  assert.equal(await read({ grant, target: sample, byPerson }, signal), state)
  read.readWhole(sample)
  assert.equal(whole, sample)
})

test('an opaque frame stops this work and reports another site without falling back', async () => {
  const signal = new AbortController().signal
  const native = Object.assign(async () => assert.fail('never use the native path'), {
    readWhole: () => {},
  })
  let notices = 0
  const read = chromePageSnapshot(
    native,
    async () => sample,
    async () => ({ status: 'other_site' }),
    () => true,
    () => sample,
    () => {
      notices++
    },
  )
  const byPerson = {
    messageId: 'human',
    sessionId: grant.sessionId,
    generation: grant.generation,
    signal,
  }

  assert.equal(await read({ grant, target: sample, byPerson }, signal), null)
  assert.equal(await read({ grant, target: sample, byPerson }, signal), null)
  assert.equal(notices, 1)
})
