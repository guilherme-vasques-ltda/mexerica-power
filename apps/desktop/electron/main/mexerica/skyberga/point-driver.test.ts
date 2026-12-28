// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { createDriverPointPinLocator } from './driver-window.ts'

const admitted = { appPid: 20, windowId: 30, identity: 'current-window' }
const grant: SkybergaGrant = {
  userId: 'user',
  deviceId: 'device',
  conversationId: 'chat',
  sessionId: 'session',
  generation: 1,
  mode: 'show',
}
const fullFrame = { x: 100, y: 120, width: 200, height: 200 }
const frame = { x: 120, y: 140, w: 40, h: 40 }
const base = {
  role: 'AXButton',
  label: 'Save',
  depth: 0,
  element_index: 1,
  element_token: 'snap:1',
  frame,
}
const signal = new AbortController().signal

test('AX pin resolves a trusted cursor and crops only frames wholly in the admitted window', async () => {
  let readCount = 0
  let surfaceIdentity = admitted.identity
  const locate = createDriverPointPinLocator(
    async (method, args) => {
      readCount++
      assert.equal(method, 'get_window_state')
      assert.equal(args.pid, admitted.appPid)
      assert.equal(args.include_screenshot, false)

      return {
        pid: admitted.appPid,
        window_id: admitted.windowId,
        snapshot_id: 'snap',
        elements: [base],
        total_element_count: 1,
      }
    },
    () => ({
      frontmost: true,
      displayId: 'one',
      scale: 2,
      windowFrame: fullFrame,
      windowTitle: 'Documents',
      appName: 'Finder',
      surfaceIdentity,
    }),
    () => ({ x: 130, y: 150 }),
    () => 1000,
  )
  const pin = await locate(grant, admitted, undefined, signal)

  assert.deepEqual(pin, {
    bounds: { x: frame.x, y: frame.y, width: frame.w, height: frame.h },
    windowBounds: fullFrame,
    appName: 'Finder',
    elementLabel: 'Save',
    geometryExpiresAt: 2000,
  })
  assert.doesNotMatch(JSON.stringify(pin), /snap:1/)
  assert.equal(
    await locate(grant, admitted, { x: 95, y: 120, width: 20, height: 20 }, signal),
    null,
  )
  surfaceIdentity = 'different-window'
  assert.equal(await locate(grant, admitted, undefined, signal), null)
  assert.equal(readCount, 2)
})

test('region and AX bounding crops refuse to overlap a secure field even away from the cursor', async () => {
  const locate = createDriverPointPinLocator(
    async () => ({
      pid: admitted.appPid,
      window_id: admitted.windowId,
      snapshot_id: 'snap',
      total_element_count: 2,
      elements: [
        base,
        {
          role: 'AXTextField',
          subrole: 'AXSecureTextField',
          depth: 1,
          parent_index: 1,
          element_index: 2,
          frame: { x: 144, y: 158, w: 12, h: 16 },
        },
      ],
    }),
    () => ({
      frontmost: true,
      displayId: 'one',
      scale: 2,
      windowFrame: fullFrame,
      windowTitle: '',
      appName: 'Fixture',
      surfaceIdentity: admitted.identity,
    }),
    () => ({ x: 130, y: 150 }),
    () => 1000,
  )

  assert.equal(await locate(grant, admitted, undefined, signal), null)
  assert.equal(
    await locate(grant, admitted, { x: 130, y: 150, width: 22, height: 22 }, signal),
    null,
  )
  assert.ok(await locate(grant, admitted, { x: 185, y: 150, width: 22, height: 22 }, signal))
})

test('a click finds the item under it, and bare ground or a drag gives an area without password fields', async () => {
  const at = { x: 130, y: 150 }
  const secure = {
    role: 'AXTextField',
    subrole: 'AXSecureTextField',
    depth: 1,
    parent_index: 1,
    element_index: 2,
    frame: { x: 250, y: 280, w: 40, h: 20 },
  }
  let clock = 1000
  const locate = createDriverPointPinLocator(
    async () => {
      // The first reading of an app takes longer than the second an old reading is good for.
      clock += 1500

      return {
        pid: admitted.appPid,
        window_id: admitted.windowId,
        snapshot_id: 'snap',
        total_element_count: 2,
        elements: [base, secure],
      }
    },
    () => ({
      frontmost: true,
      displayId: 'one',
      scale: 2,
      windowFrame: fullFrame,
      windowTitle: '',
      appName: 'Fixture',
      surfaceIdentity: admitted.identity,
    }),
    () => ({ x: 0, y: 0 }),
    () => clock,
  )
  const aim = (to: { x: number; y: number; width?: number; height?: number }) =>
    locate(grant, admitted, undefined, signal, to)
  const area = { x: 170, y: 150, width: 50, height: 40 }

  assert.equal((await aim(at))?.elementLabel, 'Save')
  assert.deepEqual((await aim(area))?.bounds, area)
  assert.equal(await aim({ x: 240, y: 270, width: 40, height: 30 }), null)
})
