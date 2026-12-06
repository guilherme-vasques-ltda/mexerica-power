import { expect, test } from 'bun:test'

import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { localRuntimeStatusSchema } from '@/lib/agent/devices/local-runtime/protocol'

import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'

/** Whether a storage stream reaches a computer that announced `status`. */
async function reaches(announced: Partial<LocalRuntimeStatus>) {
  const status = { agents: {}, ...announced } as LocalRuntimeStatus
  const presence = createMemoryPresenceStore()
  const subscribed: string[] = []
  const bus: TunnelBus = {
    publish: async () => 1,
    subscribe: async (channel) => {
      subscribed.push(channel)

      return () => undefined
    },
  }
  let closed = false

  await presence.put('ana', 'mac', { conn: 'conn-1', seenAt: Date.now(), status })
  const socket = new DeviceRuntimeSocket(
    { userId: 'ana', actorId: 'ana', deviceId: 'mac', teamId: 't', purpose: 'storage' },
    { bus, presence, livenessMs: 60_000 },
  )

  socket.addEventListener('close', () => {
    closed = true
  })
  await socket.connect()
  const reached = subscribed.length > 0 && !closed

  socket.close()

  return reached
}

test('an older computer, which never announced it keeps bots’ files, is never asked to', async () => {
  expect(await reaches({})).toBe(false)
  expect(await reaches({ fileImport: true, localUpload: true })).toBe(false)
  expect(await reaches({ botStorageDevice: true })).toBe(true)
})

test('the announcement survives the status check, which keeps only the keys it knows', () => {
  expect(localRuntimeStatusSchema.shape.botStorageDevice.parse(true)).toBe(true)
  expect(localRuntimeStatusSchema.shape.botStorageDevice.parse(undefined)).toBeUndefined()
})
