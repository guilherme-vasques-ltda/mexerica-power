import { beforeEach, expect, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'

import { shouldPrewarm } from './prewarm'

const now = Date.parse('2026-10-29T12:00:00Z')
const runtimeId = localRuntimeId({
  userId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
  deviceId: '11111111-1111-4111-8111-111111111111',
  provider: 'claude-code',
})
const recent = { userId: 'owner', runtimeId, lastActiveAt: new Date(now - 30 * 60 * 1000) }
const old = { ...recent, lastActiveAt: new Date(now - 2 * 24 * 60 * 60 * 1000) }
let device: object | null

useAgentDeviceStore({ getAgentDevice: async () => device as never })
beforeEach(() => {
  device = {}
})

test('opening prewarms only the owner’s recently active conversations', async () => {
  expect(await shouldPrewarm(recent, 'owner', false, now)).toBe(true)
  expect(await shouldPrewarm(old, 'owner', false, now)).toBe(false)
  expect(await shouldPrewarm(recent, 'viewer', false, now)).toBe(false)
  // A legacy doc without lastActiveAt fails closed instead of throwing.
  expect(await shouldPrewarm({ userId: 'owner' } as typeof recent, 'owner', false, now)).toBe(false)
})

test('writing prewarms an old conversation too, for its owner only', async () => {
  expect(await shouldPrewarm(old, 'owner', true, now)).toBe(true)
  expect(await shouldPrewarm(old, 'viewer', true, now)).toBe(false)
})

test('writing never prewarms on a Box, nor where the computer is unknown', async () => {
  device = { box: { provider: 'instabox' } }
  expect(await shouldPrewarm(old, 'owner', true, now)).toBe(false)
  expect(await shouldPrewarm(recent, 'owner', true, now)).toBe(false)
  device = null
  expect(await shouldPrewarm(old, 'owner', true, now)).toBe(false)
  expect(await shouldPrewarm({ ...old, runtimeId: undefined }, 'owner', true, now)).toBe(false)
})
