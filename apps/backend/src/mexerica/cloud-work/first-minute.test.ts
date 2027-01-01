// The seconds between a cloud computer connecting and listing its Pi, when a message may already wait.
import { expect, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { localRuntimeStatusSchema } from '@/lib/agent/devices/local-runtime/protocol'
import { resolveLocalRuntimeEndpoint } from '@/lib/claude-code-preview/local-runtime-catalog'

import { cloudWorkDeps } from './deps'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { LocalRuntimeCatalogDeps } from '@/lib/claude-code-preview/local-runtime-catalog'

const cli = { installed: true, loggedIn: true }
const withoutPi = localRuntimeStatusSchema.parse({ agents: { codex: { cli } } })
const withPi = localRuntimeStatusSchema.parse({ agents: { codex: { cli }, pi: { cli } } })
const ref = { userId: 'owner', deviceId: 'cloud-1', provider: 'pi' as const }
const device: AgentDevice = {
  userId: ref.userId,
  deviceId: ref.deviceId,
  label: 'Mexerica Cloud',
  platform: 'linux',
  allowLocalExec: true,
  listsAgents: true,
  agents: [{ provider: 'codex', signedIn: true }],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}
const resolve = (own: AgentDevice, status = withoutPi) => {
  const deps: LocalRuntimeCatalogDeps = {
    access: {
      getDevice: async () => own,
      listDevices: async () => [own],
      listBoxes: async () => [],
      listGranted: () => Promise.resolve([]),
      findGranted: () => Promise.resolve([]),
      role: async () => null,
    },
    isMember: async () => true,
    getPresence: async () => ({ conn: 'c1', seenAt: Date.now(), status }),
    signInRefused: async () => new Set(),
  }

  return resolveLocalRuntimeEndpoint('team', localRuntimeId(ref), 'owner', 'transport', deps)
}

test('a message waits for the Pi of a cloud computer that just connected', async () => {
  const cloud = { ...device, cloudWork: { workId: 'work', teamId: 'team' } }

  await expect(resolve(cloud)).rejects.toMatchObject({ code: 'runtime_offline' })
  expect((await resolve(cloud, withPi)).authKey).toBe('transport')
  // On any other computer, a Pi it does not list was removed.
  await expect(resolve(device)).rejects.toMatchObject({ code: 'runtime_not_found' })
})

test('a cloud computer is there only once it lists its Pi', async () => {
  const presence = runtimePresenceStore()
  const usedAt = () => cloudWorkDeps().usedAt(ref.userId, ref.deviceId)

  const report = (status: typeof withPi) =>
    presence.claim(ref.userId, ref.deviceId, 'c1', { conn: 'c1', seenAt: Date.now(), status })

  await report(withoutPi)
  expect(await usedAt()).toBeUndefined()
  await report(withPi)
  expect(await usedAt()).toBe(0)
  await presence.clear(ref.userId, ref.deviceId, 'c1')
})
