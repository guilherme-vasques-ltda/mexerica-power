import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { dispatchLocalExec, dispatchNestedExec } from '@/lib/agent/devices/dispatch'
import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { attachRuntimeTunnel } from '@/lib/agent/devices/local-runtime/holder'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { closeDb, connectDb, db } from '@/lib/db'
import { permitsManagedBrowserStream } from '@/mexerica/managed-browser/policy'

import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'
import { stockBinding } from '../sandbox/stock'

import { runNested } from './index'

import type { DeviceAccessDeps } from '@/lib/agent/devices/box-access'
import type { AgentDevice } from '@/lib/agent/devices/store'

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'an allowed stock device with shell off can reach only its fixed client, until suspended or replaced',
  async () => {
    await connectDb()
    const team = new ObjectId()
    const teamId = team.toHexString()
    const owner = new ObjectId()
    const userId = owner.toHexString()
    const deviceId = randomUUID()
    const machineId = randomUUID()
    const orderId = randomUUID()
    const createdAt = new Date()
    const device: AgentDevice = {
      userId,
      deviceId,
      box: { provider: 'stock', agentOnly: true, teamId },
      allowLocalExec: false,
      platform: 'linux',
      label: 'VPS',
      createdAt,
      updatedAt: createdAt,
    }
    const access: DeviceAccessDeps = {
      getDevice: async () => device,
      listDevices: async () => [device],
      listBoxes: async () => [device],
      listGranted: async () => [],
      findGranted: async () => [],
      role: async () => 'ADMINISTRATOR',
    }
    const deps = { bus: createLocalTunnelBus(), presence: createMemoryPresenceStore() }
    const commands: string[] = []
    const tunnel = await attachRuntimeTunnel(
      userId,
      deviceId,
      {
        send: (frame) => {
          if (frame.t === 'open') tunnel.receive(JSON.stringify({ t: 'opened', s: frame.s }))
          if (frame.t === 'data') {
            commands.push(frame.d)
            tunnel.receive(
              JSON.stringify({
                t: 'data',
                s: frame.s,
                d: JSON.stringify({
                  stdout: 'works',
                  stderr: 'mexerica-sandbox-v1 result\n',
                  exitCode: 0,
                }),
              }),
            )
          }
        },
        close: () => {},
      },
      {
        ...deps,
        isMember: async () => true,
        heartbeatMs: 60_000,
        permitsPurpose: (team, purpose, internalExec) =>
          permitsManagedBrowserStream(device, team, purpose, internalExec),
      },
    )

    try {
      tunnel.receive(JSON.stringify({ t: 'status', status: { agents: {}, localExec: true } }))
      tunnel.receive(JSON.stringify({ t: 'pong' }))
      await db()
        .collection('teams')
        .insertOne({
          _id: team,
          name: 'Test',
          ownerID: owner,
          members: [{ userId: owner, role: 'ADMINISTRATOR', joinedAt: createdAt }],
          createdAt,
          updatedAt: createdAt,
        })
      await stockMachines().insertOne({
        _id: machineId,
        provider: 'fixture',
        providerRef: machineId,
        region: 'eu',
        generation: 1,
        verified: true,
        blocked: false,
        orderId,
        createdAt,
      })
      await stockOrders().insertOne({
        _id: orderId,
        deviceId,
        userId,
        teamId,
        machineId,
        generation: 1,
        status: 'linked',
        attemptKey: orderId,
        createdAt,
        quote: {
          offerId: STOCK_OFFER.id,
          version: 1,
          billingCountry: 'ZZ',
          currency: 'xxx',
          amountMinor: 1,
          interval: 'month',
          planId: 'fixture',
          priceId: 'fixture',
        },
      })
      const expectedStockBinding = await stockBinding(device, teamId)
      const options = { teamId, access, deps, expectedStockBinding }
      const probe = { action: 'probe' } as const
      const closed = { status: 404 }

      await expect(dispatchNestedExec(userId, deviceId, probe, options)).rejects.toMatchObject(
        closed,
      )
      config.mexericaSandboxStockDevices.add(deviceId)
      await expect(dispatchLocalExec(userId, deviceId, 'pwd', options)).rejects.toMatchObject(
        closed,
      )
      await expect(
        dispatchLocalExec(userId, deviceId, 'pwd', { ...options, purpose: 'terminal' }),
      ).rejects.toMatchObject(closed)
      await expect(
        dispatchNestedExec(userId, deviceId, probe, { ...options, expectedStockBinding: 'wrong' }),
      ).rejects.toMatchObject(closed)
      await expect(
        dispatchNestedExec(userId, deviceId, probe, {
          ...options,
          access: { ...access, role: async () => null },
        }),
      ).rejects.toMatchObject(closed)
      expect(commands).toEqual([])
      const answer = await runNested(
        {
          teamId,
          userId,
          deviceId,
          command: 'echo isolated',
          timeoutMs: 5000,
          expectedStockBinding,
        },
        (actor, id, call, scope) => dispatchNestedExec(actor, id, call, { ...scope, access, deps }),
      )

      expect(answer).toEqual({ status: 'ok', result: { stdout: 'works', stderr: '', exitCode: 0 } })
      expect(commands).toHaveLength(1)
      expect(commands[0]).toContain('client.mjs run')
      expect(commands[0]).not.toContain('echo isolated')
      await stockOrders().updateOne(
        { _id: orderId },
        { $set: { access: { suspendedAt: createdAt, revision: 1 } } },
      )
      await expect(dispatchNestedExec(userId, deviceId, probe, options)).rejects.toMatchObject(
        closed,
      )
      await stockOrders().updateOne(
        { _id: orderId },
        { $set: { generation: 2 }, $unset: { access: '' } },
      )
      await stockMachines().updateOne({ _id: machineId }, { $set: { generation: 2 } })
      await expect(dispatchNestedExec(userId, deviceId, probe, options)).rejects.toMatchObject(
        closed,
      )
      expect(commands).toHaveLength(1)
    } finally {
      config.mexericaSandboxStockDevices.delete(deviceId)
      tunnel.closed()
      await stockOrders().deleteOne({ _id: orderId })
      await stockMachines().deleteOne({ _id: machineId })
      await db().collection('teams').deleteOne({ _id: team })
      await closeDb()
    }
  },
)
