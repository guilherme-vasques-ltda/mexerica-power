import { expect, test } from 'bun:test'

import { wakeOfflineBox } from '@/lib/agent/devices/box-wake'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { useAgentDevicePresence } from '@/lib/test/doubles/agent-devices-presence'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useBoxInstabox } from '@/lib/test/doubles/box-instabox'

import { holdsTurns, isPausing } from './pausing'

let pausingAt: Date | undefined
let heals = 0

useAgentDeviceStore({
  getAgentDevice: () =>
    Promise.resolve({ box: { provider: 'instabox', sandboxId: 'm', pausingAt } } as never),
})
useAgentDevicePresence({ isDevicePresent: () => Promise.resolve(true) })
useBoxInstabox({
  healBox: () => {
    heals += 1
  },
})

const runtimeId = localRuntimeId({ userId: 'owner', deviceId: 'box', provider: 'claude-code' })

test('while it is being paused a new turn waits in the queue, though it still looks online', async () => {
  pausingAt = new Date()
  expect(await wakeOfflineBox(runtimeId)).toBe(true)
  // Whoever pauses it wakes it; a start now would only meet the pause.
  expect(heals).toBe(0)
  pausingAt = undefined
  expect(await wakeOfflineBox(runtimeId)).toBe(false)
})

test('it holds new turns only, and never for long after a server stopped halfway', () => {
  const now = Date.now()
  const box = { pausingAt: new Date(now) }

  expect(holdsTurns(box, 'transport')).toBe(true)
  expect(holdsTurns(box, 'control')).toBe(false)
  expect(holdsTurns(undefined, 'transport')).toBe(false)
  expect(isPausing({ pausingAt: new Date(now - 3 * 60_000) }, now)).toBe(false)
})
