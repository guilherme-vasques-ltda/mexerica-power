import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { localRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { attachRuntimeTunnel } from '@/lib/agent/devices/local-runtime/holder'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { openLocalRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { isActiveTeamMember } from '@/lib/agent/devices/team-membership'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useDb } from '@/lib/test/doubles/db'
import { defaultDependencies } from '@/routes/agent/routes-device-runtime'

import { withRequestReads } from './reads'

const person = new ObjectId().toHexString()
const team = new ObjectId().toHexString()
const device = {
  userId: person,
  deviceId: 'mac',
  label: 'Mac',
  platform: 'darwin',
  allowLocalExec: true,
  createdAt: new Date(),
  updatedAt: new Date(),
}
let members: { userId: ObjectId }[] = []

useDb({
  db: (() => ({
    collection: () => ({ findOne: async () => ({ members }) }),
  })) as unknown as typeof import('@/lib/db').db,
})
useAgentDeviceStore({ getAgentDevice: async () => device })

/** What a stream asked for on the person's computer comes to: `open` or `close`. */
async function ask(bus: ReturnType<typeof createLocalTunnelBus>, presence: Presence) {
  const socket = openLocalRuntimeSocket(
    localRuntimeUrl({ userId: person, deviceId: 'mac', provider: 'claude-code' }, team, person),
    ['openab.bearer.transport', 'acp.v1'],
    { bus, presence, livenessMs: 60_000, closeRetryMs: 5 },
  )

  return new Promise<string>((resolve) => {
    for (const type of ['open', 'close']) socket.addEventListener(type, () => resolve(type))
  })
}

type Presence = ReturnType<typeof createMemoryPresenceStore>

test('a computer opens nothing for someone removed while their send is on its way', async () => {
  const bus = createLocalTunnelBus()
  const presence = createMemoryPresenceStore()
  const { isMember, canOpen } = defaultDependencies().holder
  const tunnel = await attachRuntimeTunnel(
    person,
    'mac',
    {
      send: (frame) => {
        if (frame.t === 'open') tunnel.receive(JSON.stringify({ t: 'opened', s: frame.s }))
      },
      close: () => {},
    },
    { bus, presence, isMember, canOpen, heartbeatMs: 60_000 },
  )

  tunnel.receive(
    JSON.stringify({
      t: 'status',
      status: { agents: { 'claude-code': { cli: { installed: true, loggedIn: true } } } },
    }),
  )
  tunnel.receive(JSON.stringify({ t: 'pong' }))
  await Bun.sleep(5)

  try {
    members = [{ userId: new ObjectId(person) }]
    await withRequestReads(async () => {
      expect(await isActiveTeamMember(person, team)).toBe(true)
      expect(await ask(bus, presence)).toBe('open')
      members = []
      expect(await isActiveTeamMember(person, team)).toBe(true)
      expect(await ask(bus, presence)).toBe('close')
    })
  } finally {
    tunnel.closed()
  }
})
