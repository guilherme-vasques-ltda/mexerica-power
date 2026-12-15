import { randomUUID } from 'node:crypto'

import { Sandbox } from '@insforge/instabox-sdk'
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { MongoServerError, ObjectId as MongoObjectId } from 'mongodb'

import { config } from '@/config'
import { createBox, destroyBox, killBox } from '@/lib/agent/devices/box-instabox'
import { getAgentDevice, insertBoxAgentDevice } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'
import { useBoxInstaboxAccount } from '@/lib/test/doubles/box-instabox-account'
import { useBoxInstaboxLimit } from '@/lib/test/doubles/box-instabox-limit'
import { useInstaboxMachines } from '@/lib/test/doubles/instabox-machines'
import { useJoinTokens } from '@/lib/test/doubles/join-tokens'
import { addVaultDevice, approveVaultDevice, devices, items, putVaultItem } from '@/lib/vault'
import * as grants from '@/mexerica/mcp-assist/grants'
import { departureId, killDepartedBox } from '@/mexerica/team-data/origin/box-departures'
import { ids, seedTeam } from '@/mexerica/team-data/origin/fixtures'
import { tieAddedDevice } from '@/mexerica/vault-approval/approval'
import * as entries from '@/mexerica/vault-entries/legacy-link'
import { getVaultEntry, putVaultEntry } from '@/mexerica/vault-entries/store'
import { protectBox } from '@/mexerica/vault-readers'
import { MARKS_BEGAN, vaultAccount } from '@/mexerica/vault-restart/test-account'

type Computer = { userId: string; deviceId: string }
type Options = Parameters<typeof Sandbox.create>[1]
const publicKey = Buffer.alloc(32, 1).toString('base64')
const grantRows = () => db().collection('mexerica_mcp_device_grants')
const retired = () => db().collection('agent_devices_forgotten')

useBoxInstaboxAccount({
  boxConnection: () =>
    Promise.resolve({ apiKey: 'test', requestTimeoutMs: 1, operationTimeoutMs: 1 }),
  findInstaboxAccount: () => Promise.resolve({} as never),
})
useBoxInstaboxLimit({
  boxSize: () => Promise.resolve({ vcpus: 2, memMiB: 4096 }),
  teamBoxUsage: () => Promise.reject(new Error('no billing in fixture')),
})
useInstaboxMachines({ listMachines: () => Promise.resolve([{ sandboxId: 'fixture' }] as never) })
useJoinTokens({ deleteDeviceJoinTokens: () => Promise.resolve() })

async function seed(computer: Computer, userId: string) {
  const other = await addVaultDevice(userId, 'Desktop', publicKey)
  const pending = await addVaultDevice(userId, 'Box', publicKey)
  const sessionId = randomUUID()

  await tieAddedDevice(userId, other.id, sessionId)
  const linked = await approveVaultDevice(userId, pending.id, { sessionId })
  const keys = [other.id, linked.id].map((deviceId) => ({ deviceId, wrapped: 'fixture' }))
  const id = randomUUID()

  await devices().updateOne({ _id: linked.id, userId }, { $set: { computer } })
  await putVaultItem(userId, 'classic', 'fixture', keys, null)
  await putVaultEntry(userId, id, { summary: 'fixture', body: 'fixture', keys, revision: null })
  await grantRows().insertMany(keys.map(({ deviceId }) => ({ userId, deviceId })))

  return async (removed: boolean) => {
    const expected = removed ? keys.slice(0, 1) : keys

    expect((await items().findOne({ userId }))?.keys).toEqual(expected)
    expect(await getVaultEntry(userId, id)).toMatchObject({ keys: expected, rekey: removed })
    expect(await devices().countDocuments({ userId })).toBe(expected.length)
    expect(await grantRows().countDocuments({ userId })).toBe(expected.length)
    for (const { deviceId } of expected) {
      expect(await devices().findOne({ userId, _id: deviceId })).not.toBeNull()
      expect(await grantRows().findOne({ userId, deviceId })).not.toBeNull()
    }
  }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Box removal transaction', () => {
  beforeAll(async () => {
    process.env.MEXERICA_VAULT_HISTORY_SINCE ??= MARKS_BEGAN
    await connectDb()
  })
  afterAll(closeDb)

  test('with approval enabled, only an untied Box with another enrolled reader can leave automatically', async () => {
    const previous = process.env.MEXERICA_VAULT_APPROVAL_V2
    const restart = process.env.MEXERICA_VAULT_RESTART
    const history = process.env.MEXERICA_VAULT_HISTORY_SINCE
    const userId = await vaultAccount()
    const deviceId = randomUUID()
    const sessionId = randomUUID()
    const computer = { userId, deviceId }
    const remove = () => protectBox(userId, deviceId, undefined, true)

    try {
      process.env.MEXERICA_VAULT_APPROVAL_V2 = 'true'
      process.env.MEXERICA_VAULT_RESTART = 'true'
      process.env.MEXERICA_VAULT_HISTORY_SINCE = MARKS_BEGAN
      const first = await addVaultDevice(userId, 'First', publicKey)

      expect(first.state).toBe('enrolled')
      await devices().updateOne({ _id: first.id }, { $set: { computer } })
      await expect(remove()).rejects.toMatchObject({ code: 'vault_box_in_use' })
      await devices().updateOne({ _id: first.id }, { $unset: { computer: '' } })
      await tieAddedDevice(userId, first.id, sessionId)
      const other = await addVaultDevice(userId, 'Other', publicKey)

      await approveVaultDevice(userId, other.id, { sessionId })
      await devices().updateOne({ _id: first.id }, { $set: { computer } })
      await expect(remove()).rejects.toMatchObject({ code: 'vault_box_in_use' })
      expect(await retired().findOne(computer)).toBeNull()
      expect(await devices().countDocuments({ userId })).toBe(2)
      await devices().updateOne({ _id: first.id }, { $unset: { computer: '' } })
      await devices().updateOne({ _id: other.id }, { $set: { computer } })
      await remove()
      expect(
        await db()
          .collection('users')
          .findOne({ _id: new MongoObjectId(userId) }),
      ).toMatchObject({
        vaultUsedAt: expect.any(Date),
      })
      expect(await devices().findOne({ userId, _id: first.id })).toMatchObject({ sessionId })
      expect(await devices().findOne({ userId, _id: other.id })).toBeNull()
    } finally {
      if (previous === undefined) delete process.env.MEXERICA_VAULT_APPROVAL_V2
      else process.env.MEXERICA_VAULT_APPROVAL_V2 = previous
      if (restart === undefined) delete process.env.MEXERICA_VAULT_RESTART
      else process.env.MEXERICA_VAULT_RESTART = restart
      if (history === undefined) delete process.env.MEXERICA_VAULT_HISTORY_SINCE
      else process.env.MEXERICA_VAULT_HISTORY_SINCE = history
    }
  })

  test.each(['kill', 'destroy', 'discard', 'departed', 'discard-retry'])(
    '%s rolls back both accounts before any machine cleanup',
    async (path) => {
      const userId = await vaultAccount()
      const teamId = (await seedTeam(ids().oid)).toHexString()
      const computer: Computer = { userId, deviceId: randomUUID() }
      const discard = path === 'discard' || path === 'discard-retry'
      const retryOrder = path === 'discard-retry'
      const box = {
        provider: 'instabox' as const,
        teamId,
        sandboxId: 'fixture',
        credentialScope: 'engine-restricted' as const,
      }
      const image = config.box.isolatedImage
      const previous = config.box.instabox
      const previousUrl = config.agent.publicBackendUrl
      const kill = spyOn(Sandbox, 'kill').mockResolvedValue(true)
      const checks: Awaited<ReturnType<typeof seed>>[] = []
      const prepare = async () => {
        checks.push(await seed(computer, userId), await seed(computer, await vaultAccount()))
      }
      const order = spyOn(Sandbox, 'create').mockImplementation(
        async (template?: string | Options, options?: Options) => {
          const metadata = (typeof template === 'string' ? options : template)?.metadata

          computer.deviceId = metadata!.deviceId!
          await prepare()
          throw new Error('interrupted order')
        },
      )
      const revoke = spyOn(grants, 'forgetDeviceGrant').mockImplementation(
        async (filter, session) => {
          await grantRows().deleteMany(filter, { session })
        },
      )
      const real = entries.dropEntryKeys
      let failure: 'abort' | 'retry' | 'none' = retryOrder ? 'retry' : 'abort'
      let writes = 0
      const drop = spyOn(entries, 'dropEntryKeys').mockImplementation(
        async (owner, id, session) => {
          const result = await real(owner, id, session)

          writes++
          if (writes % 2 !== 0) return result
          if (failure === 'abort') throw new Error('abort typed write')
          if (failure === 'retry') {
            failure = 'none'
            throw new MongoServerError({
              message: 'retry',
              errorLabels: ['TransientTransactionError'],
            })
          }

          return result
        },
      )
      const remove = () => {
        if (path === 'kill') return killBox(userId, computer.deviceId)
        if (path === 'departed')
          return killDepartedBox({
            ...computer,
            box,
            teamId,
            recordedAt: new Date(),
            _id: departureId(userId, computer.deviceId),
          })

        return destroyBox(userId, computer.deviceId)
      }

      try {
        config.box.instabox = { apiKey: 'fixture' }
        config.box.isolatedImage = {
          template: 'test',
          artifacts: { worker: 'x', engineHost: 'x', piChild: 'x', confinement: 'x' },
        }
        config.agent.publicBackendUrl = 'https://api.example.test'
        if (discard) {
          await expect(createBox(userId, teamId, 'Box', { isolated: true })).rejects.toMatchObject({
            code: 'box_unavailable',
          })
        } else {
          await insertBoxAgentDevice(userId, {
            deviceId: computer.deviceId,
            box,
            label: 'Box',
            platform: 'linux',
            allowLocalExec: true,
          })
          await prepare()
          await expect(remove()).rejects.toThrow('abort typed write')
        }
        expect(checks).toHaveLength(2)
        if (!retryOrder) {
          expect(drop).toHaveBeenCalledTimes(2)
          expect(kill).not.toHaveBeenCalled()
          expect(await retired().findOne(computer)).toBeNull()
          expect(await getAgentDevice(userId, computer.deviceId)).not.toBeNull()
          for (const check of checks) await check(false)
          failure = 'retry'
          await remove()
        }
        expect(drop).toHaveBeenCalledTimes(retryOrder ? 4 : 6)
        expect(revoke).toHaveBeenCalledTimes(retryOrder ? 4 : 6)
        expect(kill).toHaveBeenCalledTimes(1)
        expect(order).toHaveBeenCalledTimes(discard ? 1 : 0)
        expect(await retired().findOne(computer)).toMatchObject({ vaultRetired: true })
        for (const check of checks) await check(true)
      } finally {
        order.mockRestore()
        kill.mockRestore()
        revoke.mockRestore()
        drop.mockRestore()
        config.box.isolatedImage = image
        config.box.instabox = previous
        config.agent.publicBackendUrl = previousUrl
      }
    },
  )
})
