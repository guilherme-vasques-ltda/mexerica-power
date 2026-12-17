// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { Sandbox } from '@insforge/instabox-sdk'
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, withTransaction } from '@/lib/db'
import { deleteTeam } from '@/lib/identity/team-removal'
import { useBoxInstaboxAccount } from '@/lib/test/doubles/box-instabox-account'
import { useBoxInstaboxLimit } from '@/lib/test/doubles/box-instabox-limit'
import { useInstaboxMachines } from '@/lib/test/doubles/instabox-machines'
import { useJoinTokens } from '@/lib/test/doubles/join-tokens'
import {
  addVaultDevice,
  approveVaultDevice,
  devices,
  exclusive,
  getVaultItem,
  items,
  linkVaultDevice,
  listVaultDevices,
  putVaultItem,
} from '@/lib/vault'
import {
  boxDepartures,
  departureId,
  killDepartedBox,
} from '@/mexerica/team-data/origin/box-departures'
import { ids, seedTeam } from '@/mexerica/team-data/origin/fixtures'
import { boxesDomain } from '@/mexerica/team-data/origin/machines'
import { tieAddedDevice } from '@/mexerica/vault-approval/approval'
import { MARKS_BEGAN, vaultAccount } from '@/mexerica/vault-restart/test-account'
import { entries, getVaultEntry, putVaultEntry } from '@/mexerica/vault-entries/store'

import { createBox, destroyBox, killBox } from './box-instabox'
import { getAgentDevice, insertBoxAgentDevice } from './store'

import type { Target } from '@/mexerica/team-data/origin/types'

type SandboxOptions = Parameters<typeof Sandbox.create>[1]

const keysFor = (...ids: string[]) =>
  ids.map((deviceId) => ({ deviceId, wrapped: `w-${deviceId}` }))
const publicKey = Buffer.alloc(32, 1).toString('base64')

useBoxInstaboxAccount({
  boxConnection: () =>
    Promise.resolve({ apiKey: 'test', requestTimeoutMs: 1, operationTimeoutMs: 1 }),
  findInstaboxAccount: () => Promise.resolve({} as never),
})
useBoxInstaboxLimit({
  boxSize: () => Promise.resolve({ vcpus: 2, memMiB: 4096 }),
  teamBoxUsage: () => Promise.reject(new Error('usage history is not recorded in this test')),
})
const installMachines = useInstaboxMachines({})

useJoinTokens({ deleteDeviceJoinTokens: () => Promise.resolve() })

async function shareBox(userId: string, deviceId: string, soleReader?: 'classic' | 'typed') {
  const computer = { userId, deviceId }
  const entry = randomUUID()
  const desktop = await addVaultDevice(userId, 'Desktop', publicKey)
  const pending = await addVaultDevice(userId, 'Box', publicKey, computer)
  const sessionId = randomUUID()

  await tieAddedDevice(userId, desktop.id, sessionId)
  const box = await approveVaultDevice(userId, pending.id, { sessionId })

  await putVaultItem(userId, 'classic', 'ciphertext', keysFor(box.id, desktop.id), null)
  await putVaultEntry(userId, entry, {
    summary: 'summary',
    body: 'body',
    keys: keysFor(box.id, desktop.id),
    revision: null,
  })

  if (soleReader === 'classic')
    await items().updateOne({ userId }, { $set: { keys: keysFor(box.id) } })
  if (soleReader === 'typed')
    await entries().updateOne({ userId }, { $set: { keys: keysFor(box.id) } })

  return { userId, deviceId, desktop, box, entry }
}

async function fixture(soleReader?: 'classic' | 'typed', teamId = new ObjectId().toHexString()) {
  const userId = await vaultAccount()
  const deviceId = randomUUID()

  await insertBoxAgentDevice(userId, {
    deviceId,
    label: 'Box',
    platform: 'linux',
    allowLocalExec: true,
    box: {
      provider: 'instabox',
      teamId,
      sandboxId: 'fake-machine',
      accountId: 'test',
      credentialScope: 'engine-restricted',
    },
  })

  return shareBox(userId, deviceId, soleReader)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Box destruction and the real Vault', () => {
  beforeAll(async () => {
    process.env.MEXERICA_VAULT_HISTORY_SINCE ??= MARKS_BEGAN
    await connectDb()
  })
  afterAll(async () => {
    await closeDb()
  })

  test('team removal rolls back a prior isolated detachment if another Box is still needed', async () => {
    const owner = ids()
    const team = await seedTeam(owner.oid)
    const teamId = team.toHexString()
    const first = await fixture(undefined, teamId)
    const second = await fixture('typed', teamId)
    const kill = spyOn(Sandbox, 'kill').mockResolvedValue(true)

    try {
      await expect(deleteTeam(teamId, owner.hex)).rejects.toMatchObject({
        code: 'vault_box_in_use',
      })
      expect(kill).not.toHaveBeenCalled()
      for (const { userId, deviceId, box, entry } of [first, second]) {
        expect(await getAgentDevice(userId, deviceId)).not.toBeNull()
        expect((await getVaultItem(userId, 'classic')).keys).toContainEqual(keysFor(box.id)[0]!)
        expect((await getVaultEntry(userId, entry)).keys).toContainEqual(keysFor(box.id)[0]!)
        expect(await devices().findOne({ _id: box.id, userId })).not.toBeNull()
      }
      await putVaultEntry(second.userId, second.entry, {
        summary: 'summary',
        body: 'body',
        revision: 1,
        keys: keysFor(second.desktop.id, second.box.id),
      })
      expect(await deleteTeam(teamId, owner.hex)).toBe('deleted')
      for (const { userId, box, desktop, entry } of [first, second]) {
        expect(await devices().findOne({ _id: box.id, userId })).toBeNull()
        expect(await getVaultEntry(userId, entry)).toMatchObject({
          keys: keysFor(desktop.id),
          rekey: true,
        })
      }
      expect(kill).not.toHaveBeenCalled()
    } finally {
      kill.mockRestore()
    }
  })

  test('classic and typed wraps disappear before the provider is called', async () => {
    const { userId, deviceId, desktop, box, entry } = await fixture()
    const kill = spyOn(Sandbox, 'kill').mockImplementation(async () => {
      const [enrolled, classic, typed] = await Promise.all([
        listVaultDevices(userId),
        getVaultItem(userId, 'classic'),
        getVaultEntry(userId, entry),
      ])

      expect(box.id).not.toBe(deviceId)
      expect(enrolled.map(({ id }) => id)).toEqual([desktop.id])
      expect(classic).toMatchObject({ ciphertext: 'ciphertext', keys: keysFor(desktop.id) })
      expect(typed).toMatchObject({ body: 'body', keys: keysFor(desktop.id), rekey: true })

      return true
    })

    try {
      expect(await destroyBox(userId, deviceId)).toBe(true)
      expect(kill).toHaveBeenCalledTimes(1)
    } finally {
      kill.mockRestore()
    }
  })

  test.each(['classic', 'typed'] as const)('the sole %s reader stops destruction', async (kind) => {
    const { userId, deviceId, box, entry } = await fixture(kind)
    const kill = spyOn(Sandbox, 'kill').mockResolvedValue(true)

    try {
      await expect(destroyBox(userId, deviceId)).rejects.toMatchObject({
        code: 'vault_box_in_use',
      })
      expect(kill).not.toHaveBeenCalled()
      expect(await getAgentDevice(userId, deviceId)).not.toBeNull()
      expect(await addVaultDevice(userId, 'Box', publicKey, { userId, deviceId })).toEqual(box)
      expect((await getVaultItem(userId, 'classic')).keys).toContainEqual(keysFor(box.id)[0]!)
      expect(await getVaultEntry(userId, entry)).toMatchObject({ rekey: false })
      expect((await getVaultEntry(userId, entry)).keys).toContainEqual(keysFor(box.id)[0]!)
    } finally {
      kill.mockRestore()
    }
  })

  test('a failing kill leaves a retry reference and the Box cannot link again', async () => {
    const { userId, deviceId, desktop, entry } = await fixture()
    const insideKill = Promise.withResolvers<undefined>()
    const finishKill = Promise.withResolvers<undefined>()
    const kill = spyOn(Sandbox, 'kill').mockImplementationOnce(async () => {
      insideKill.resolve(undefined)
      await finishKill.promise
      throw new Error('fake provider is down')
    })

    kill.mockResolvedValue(true)
    const destroying = destroyBox(userId, deviceId)

    try {
      await Promise.race([insideKill.promise, destroying])
      expect(kill).toHaveBeenCalledTimes(1)
      await expect(
        addVaultDevice(userId, 'Box', publicKey, { userId, deviceId }),
      ).rejects.toMatchObject({
        code: 'vault_devices_changed',
      })
      await expect(linkVaultDevice(userId, desktop.id, deviceId)).rejects.toMatchObject({
        code: 'vault_devices_changed',
      })
      finishKill.resolve(undefined)
      expect(await destroying).toBe(false)
      const kept = await boxDepartures().findOne({ _id: departureId(userId, deviceId) })

      expect(kept).toMatchObject({ box: { sandboxId: 'fake-machine', accountId: 'test' } })
      await expect(killDepartedBox(kept!)).resolves.toBe(true)
      expect(kill).toHaveBeenCalledTimes(2)
      expect((await listVaultDevices(userId)).map(({ id }) => id)).toEqual([desktop.id])
      expect(await getVaultItem(userId, 'classic')).toMatchObject({ keys: keysFor(desktop.id) })
      expect(await getVaultEntry(userId, entry)).toMatchObject({
        keys: keysFor(desktop.id),
        rekey: true,
      })
    } finally {
      finishKill.resolve(undefined)
      await destroying.catch(() => null)
      kill.mockRestore()
    }
  })

  test('a concurrent Vault write makes destruction retry and recheck the last reader', async () => {
    const { userId, deviceId, box, desktop } = await fixture()
    const holding = Promise.withResolvers<undefined>()
    const release = Promise.withResolvers<undefined>()
    const kill = spyOn(Sandbox, 'kill').mockResolvedValue(true)
    const item = await getVaultItem(userId, 'classic')
    const writing = exclusive(userId, async () => {
      holding.resolve(undefined)
      await release.promise
    }).then(async () => {
      await expect(
        putVaultItem(userId, 'classic', item.ciphertext, keysFor(box.id), item.updatedAt),
      ).rejects.toMatchObject({ code: 'vault_personal_reader_required' })
      await items().updateOne({ userId }, { $set: { keys: keysFor(box.id) } })

      return getVaultItem(userId, 'classic')
    })

    try {
      await Promise.race([holding.promise, writing])
      await expect(killBox(userId, deviceId)).rejects.toMatchObject({ code: 'vault_busy' })
      expect(kill).not.toHaveBeenCalled()
      release.resolve(undefined)
      const changed = await writing

      await expect(killBox(userId, deviceId)).rejects.toMatchObject({ code: 'vault_box_in_use' })
      await putVaultItem(
        userId,
        'classic',
        changed.ciphertext,
        keysFor(desktop.id),
        changed.updatedAt,
      )
      await killBox(userId, deviceId)
      await killBox(userId, deviceId)
      expect(kill).toHaveBeenCalledTimes(2)
      expect((await listVaultDevices(userId)).map(({ id }) => id)).toEqual([desktop.id])
    } finally {
      release.resolve(undefined)
      await writing.catch(() => null)
      kill.mockRestore()
    }
  })

  test('a legacy link in another Vault keeps both Vaults intact if it is the last reader', async () => {
    const { userId, deviceId, box, desktop } = await fixture()
    const guest = await vaultAccount()
    const other = await addVaultDevice(guest, 'Desktop', publicKey)
    const linked = await addVaultDevice(guest, 'Legacy Box', publicKey)

    const sessionId = randomUUID()

    await tieAddedDevice(guest, other.id, sessionId)
    await approveVaultDevice(guest, linked.id, { sessionId })
    const only = await putVaultItem(guest, 'legacy', 'ciphertext', keysFor(linked.id), null)

    await devices().updateOne(
      { _id: linked.id, userId: guest },
      { $set: { computer: { userId, deviceId } } },
    )
    const kill = spyOn(Sandbox, 'kill').mockResolvedValue(true)

    try {
      await expect(destroyBox(userId, deviceId)).rejects.toMatchObject({
        code: 'vault_box_in_use',
      })
      expect(kill).not.toHaveBeenCalled()
      expect(await getVaultItem(userId, 'classic')).toMatchObject({
        keys: keysFor(box.id, desktop.id),
      })
      expect(await getVaultItem(guest, 'legacy')).toMatchObject({ keys: keysFor(linked.id) })
      await putVaultItem(
        guest,
        'legacy',
        only.ciphertext,
        keysFor(linked.id, other.id),
        only.updatedAt,
      )
      expect(await destroyBox(userId, deviceId)).toBe(true)
      expect(await getVaultItem(guest, 'legacy')).toMatchObject({ keys: keysFor(other.id) })
    } finally {
      kill.mockRestore()
    }
  })

  test('team erasure leaves a sole reader registered and rolls back Vault changes with its transaction', async () => {
    const oid = new ObjectId()
    const target: Target = {
      kind: 'team',
      id: oid.toHexString(),
      oid,
      jobId: 'test',
      now: new Date(),
    }
    const { userId, deviceId, box, desktop, entry } = await fixture('typed', target.id)
    const domain = boxesDomain()
    const manifest = await domain.discover(target)
    const block = () =>
      withTransaction(async (session) => {
        await domain.block!(target, manifest, session)
      })

    await expect(block()).rejects.toMatchObject({ code: 'vault_box_in_use' })
    expect(await getAgentDevice(userId, deviceId)).not.toBeNull()
    await putVaultEntry(userId, entry, {
      summary: 'summary',
      body: 'body',
      keys: keysFor(box.id, desktop.id),
      revision: 1,
    })
    await expect(
      withTransaction(async (session) => {
        await domain.block!(target, manifest, session)
        throw new Error('force rollback')
      }),
    ).rejects.toThrow('force rollback')
    expect(await getAgentDevice(userId, deviceId)).not.toBeNull()
    expect(await getVaultEntry(userId, entry)).toMatchObject({
      keys: keysFor(box.id, desktop.id),
      rekey: false,
    })
    await block()
    expect(await getAgentDevice(userId, deviceId)).toBeNull()
    expect(await getVaultEntry(userId, entry)).toMatchObject({
      keys: keysFor(desktop.id),
      rekey: true,
    })
    expect(await boxDepartures().findOne({ _id: departureId(userId, deviceId) })).not.toBeNull()
  })

  test('an interrupted order unlinks by computer id before looking for a machine', async () => {
    const userId = await vaultAccount()
    const image = config.box.isolatedImage
    const previous = config.box.instabox
    const previousUrl = config.agent.publicBackendUrl
    let shared: Awaited<ReturnType<typeof shareBox>> | undefined
    let devicesAtLookup: Awaited<ReturnType<typeof listVaultDevices>> | undefined
    const create = spyOn(Sandbox, 'create').mockImplementation(
      async (template?: string | SandboxOptions, options?: SandboxOptions) => {
        const metadata = (typeof template === 'string' ? options : template)?.metadata

        shared = await shareBox(userId, metadata!.deviceId!)
        throw new Error('fake provider interrupted the order')
      },
    )
    const kill = spyOn(Sandbox, 'kill').mockRejectedValue(new Error('fake provider is down'))

    config.box.instabox = { apiKey: 'test' }
    config.box.isolatedImage = {
      template: 'test',
      artifacts: { worker: 'x', engineHost: 'x', piChild: 'x', confinement: 'x' },
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    installMachines({
      listMachines: async (_conn, metadata) => {
        if (metadata.deviceId === shared?.deviceId) devicesAtLookup = await listVaultDevices(userId)

        return [{ sandboxId: 'fake-order' }] as never
      },
    })
    try {
      await expect(
        createBox(userId, (await seedTeam(ids().oid)).toHexString(), 'Box', { isolated: true }),
      ).rejects.toMatchObject({
        code: 'box_unavailable',
      })
      expect(shared).toBeDefined()
      const { deviceId, desktop, entry } = shared!

      expect(kill).toHaveBeenCalledTimes(1)
      expect(devicesAtLookup?.map(({ id }) => id)).toEqual([desktop.id])
      expect(await getVaultItem(userId, 'classic')).toMatchObject({ keys: keysFor(desktop.id) })
      expect(await getVaultEntry(userId, entry)).toMatchObject({
        keys: keysFor(desktop.id),
        rekey: true,
      })
      expect(await getAgentDevice(userId, deviceId)).toBeNull()
      expect(await boxDepartures().findOne({ _id: departureId(userId, deviceId) })).toMatchObject({
        box: { credentialScope: 'engine-restricted' },
      })
    } finally {
      installMachines({})
      config.box.isolatedImage = image
      config.box.instabox = previous
      config.agent.publicBackendUrl = previousUrl
      create.mockRestore()
      kill.mockRestore()
    }
  })
})
