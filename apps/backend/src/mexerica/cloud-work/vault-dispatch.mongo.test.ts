import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import {
  dispatchLocalExec,
  dispatchVaultKeygen,
  vaultKeygenCommand,
} from '@/lib/agent/devices/dispatch'
import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { attachRuntimeTunnel } from '@/lib/agent/devices/local-runtime/holder'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { computerPublicKey } from '@/lib/vault-computer'

import { BOAT_PROVIDER } from '../box-drivers/boat/driver'
import { cloudMachines } from '../box-drivers/machines'
import { permitsManagedBrowserStream } from '../managed-browser/policy'

import { cloudWorkAvailabilityDeps } from './deps'
import { cloudDeviceId } from './device'
import { cloudWorkSpans } from './spans'

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'an active Work admits its own vault operation but not a direct shell',
  async () => {
    await connectDb()
    const team = new ObjectId()
    const user = new ObjectId()
    const owner = { userId: user.toHexString(), teamId: team.toHexString(), workId: randomUUID() }
    const { userId, teamId } = owner
    const deviceId = cloudDeviceId(owner)
    const id = randomUUID()
    const now = new Date()
    const device = {
      userId,
      deviceId,
      cloudWork: { ...owner, agentOnly: true as const },
      platform: 'linux' as const,
      label: 'Work',
      credentialHash: 'fixture',
      allowLocalExec: true,
      createdAt: now,
      updatedAt: now,
    }
    const key = Buffer.alloc(32, 1).toString('base64')
    const commands: string[] = []
    const deps = { bus: createLocalTunnelBus(), presence: createMemoryPresenceStore() }
    const tunnel = await attachRuntimeTunnel(
      userId,
      deviceId,
      {
        send(frame) {
          if (frame.t === 'open') tunnel.receive(JSON.stringify({ t: 'opened', s: frame.s }))
          if (frame.t === 'data') {
            commands.push(frame.d)
            tunnel.receive(
              JSON.stringify({
                t: 'data',
                s: frame.s,
                d: JSON.stringify({ stdout: key, stderr: '', exitCode: 0 }),
              }),
            )
          }
        },
        close() {},
      },
      {
        ...deps,
        isMember: async () => true,
        permitsPurpose: (scope, purpose, internalExec) =>
          permitsManagedBrowserStream(device, scope, purpose, internalExec),
      },
    )
    const limits = cloudWorkAvailabilityDeps.limits

    cloudWorkAvailabilityDeps.limits = async () => ({
      teamSeconds: 3600,
      maxRunning: 1,
      dailyMicros: 1,
      microsPerHour: 1,
    })
    try {
      await teams().insertOne({
        _id: team,
        name: 'Fixture',
        ownerID: user,
        createdBy: userId,
        createdAt: now,
        updatedAt: now,
        members: [{ userId: user, role: 'OWNER', joinedAt: now }],
      } as never)
      await agentDevices().insertOne(device)
      await cloudMachines().insertOne({
        ...owner,
        _id: id,
        machineId: 'fixture',
        deviceId,
        provider: BOAT_PROVIDER,
        size: 'default',
        ephemeral: false,
        createdBy: userId,
        createdAt: now,
      })
      await cloudWorkSpans().insertOne({
        _id: id,
        cloudMachineId: id,
        teamId,
        userId,
        microsPerHour: 1,
        from: now,
        readyAt: now,
        until: new Date(Date.now() + 60_000),
        open: true,
      })
      tunnel.receive(JSON.stringify({ t: 'status', status: { agents: {}, localExec: true } }))
      tunnel.receive(JSON.stringify({ t: 'pong' }))

      const command = vaultKeygenCommand(userId)

      await expect(
        dispatchLocalExec(userId, deviceId, command, { teamId, deps }),
      ).rejects.toMatchObject({
        code: 'managed_computer_agent_only',
      })
      expect(
        await computerPublicKey(userId, teamId, deviceId, {
          run: (actor, team, target, received) =>
            dispatchVaultKeygen(actor, target, received, { teamId: team, deps }),
        }),
      ).toBe(key)
      expect(commands).toEqual([command])
    } finally {
      cloudWorkAvailabilityDeps.limits = limits
      tunnel.closed()
      await cloudWorkSpans().deleteOne({ _id: id })
      await cloudMachines().deleteOne({ _id: id })
      await agentDevices().deleteOne({ deviceId, userId })
      await teams().deleteOne({ _id: team })
      await closeDb()
    }
  },
)
