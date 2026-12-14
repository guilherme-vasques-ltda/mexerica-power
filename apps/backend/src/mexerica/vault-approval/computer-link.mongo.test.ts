import { generateKeyPairSync, randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'

import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'
import { createUserSession, findLiveSession } from '@/lib/identity/sessions'
import { addVaultDevice, approveVaultDevice, linkVaultDevice } from '@/lib/vault'
import { desktopKey } from '@/lib/vault-computer'

import { MARKS_BEGAN, vaultAccount } from '@/mexerica/vault-restart/test-account'

import { devices, tieAddedDevice } from './approval'

// Fictional people, computers and devices in a throwaway database (MEP-539).
const on = !!process.env.TEST_MONGODB_URI

const key = () =>
  generateKeyPairSync('x25519')
    .publicKey.export({ format: 'der', type: 'spki' })
    .subarray(-32)
    .toString('base64')

beforeAll(async () => {
  if (on) await connectDb()
})
afterAll(async () => {
  delete process.env.MEXERICA_VAULT_APPROVAL_V2
  delete process.env.MEXERICA_VAULT_RESTART
  delete process.env.MEXERICA_VAULT_HISTORY_SINCE
  if (on) await closeDb()
})
beforeEach(() => {
  process.env.MEXERICA_VAULT_APPROVAL_V2 = 'true'
  process.env.MEXERICA_VAULT_RESTART = 'true'
  process.env.MEXERICA_VAULT_HISTORY_SINCE = MARKS_BEGAN
})

async function computer(userId: string, extra: Record<string, unknown> = {}) {
  const deviceId = randomUUID()
  const now = new Date()

  await agentDevices().insertOne({
    userId,
    deviceId,
    label: 'Computer',
    platform: 'linux',
    allowLocalExec: false,
    createdAt: now,
    updatedAt: now,
    ...extra,
  } as never)

  return deviceId
}

/** A phone (enrolled), the person's own computer, and a Box that reads with its own key. */
async function vault() {
  const userId = await vaultAccount()
  const phone = await addVaultDevice(userId, 'Phone', key())
  const session = (await findLiveSession(await createUserSession(userId), false))!._id.toString()

  await tieAddedDevice(userId, phone.id, session)
  const own = await computer(userId)
  const boxId = await computer(userId, { box: { provider: 'instabox', teamId: 't' } })
  const box = await addVaultDevice(userId, 'Box', key(), { userId, deviceId: boxId })

  await approveVaultDevice(userId, box.id, { sessionId: session })

  return { userId, phone, own, boxId, box }
}

const refused = { code: 'vault_computer_link' }
const doc = (id: string) => devices().findOne({ _id: id })

test.skipIf(!on)('a device is never linked to a Box, and a Box keeps reading as one', async () => {
  const v = await vault()

  await expect(linkVaultDevice(v.userId, v.phone.id, v.boxId)).rejects.toMatchObject(refused)
  expect(await doc(v.box.id)).toMatchObject({ computer: { userId: v.userId, deviceId: v.boxId } })
  expect((await doc(v.box.id))?.desktop).toBeUndefined()
  expect((await doc(v.phone.id))?.computer).toBeUndefined()
})

test.skipIf(!on)('the key a computer reads with is never linked again', async () => {
  const v = await vault()

  await expect(linkVaultDevice(v.userId, v.box.id, v.own)).rejects.toMatchObject(refused)
  expect((await doc(v.box.id))?.desktop).toBeUndefined()
})

test.skipIf(!on)(
  'a computer added with a join token is not linked, even once revoked',
  async () => {
    const v = await vault()
    const joined = await computer(v.userId, { credentialHash: randomUUID() })

    await expect(linkVaultDevice(v.userId, v.phone.id, joined)).rejects.toMatchObject(refused)
    const reader = await addVaultDevice(v.userId, 'Joined', key(), {
      userId: v.userId,
      deviceId: joined,
    })

    await agentDevices().updateOne(
      { userId: v.userId, deviceId: joined },
      { $unset: { credentialHash: '' } },
    )
    await expect(linkVaultDevice(v.userId, v.phone.id, joined)).rejects.toMatchObject({
      code: 'vault_computer_has_key',
    })
    expect(await doc(reader.id)).toMatchObject({ computer: { userId: v.userId, deviceId: joined } })
  },
)

test.skipIf(!on)('a computer that is unknown, or someone else’s, is not linked', async () => {
  const v = await vault()
  const theirs = await computer(randomUUID())

  await expect(linkVaultDevice(v.userId, v.phone.id, randomUUID())).rejects.toMatchObject(refused)
  await expect(linkVaultDevice(v.userId, v.phone.id, theirs)).rejects.toMatchObject(refused)
  await expect(linkVaultDevice(v.userId, randomUUID(), v.own)).rejects.toMatchObject({
    code: 'not_found',
  })
})

test.skipIf(!on)(
  'the person’s own computer links, and the link moves between their devices',
  async () => {
    const v = await vault()
    const laptop = await addVaultDevice(v.userId, 'Laptop', key())

    await linkVaultDevice(v.userId, v.phone.id, v.own)
    await linkVaultDevice(v.userId, v.phone.id, v.own)
    expect(await doc(v.phone.id)).toMatchObject({ desktop: true })
    await linkVaultDevice(v.userId, laptop.id, v.own)
    expect(await doc(laptop.id)).toMatchObject({ desktop: true })
    expect((await doc(v.phone.id))?.computer).toBeUndefined()
  },
)

test.skipIf(!on)(
  'a computer whose CLI added its own key keeps it; Desktop is told how to take over without losing it',
  async () => {
    const v = await vault()
    const own = await computer(v.userId)
    const cli = await addVaultDevice(v.userId, 'CLI', key(), { userId: v.userId, deviceId: own })

    await expect(linkVaultDevice(v.userId, v.phone.id, own)).rejects.toMatchObject({
      code: 'vault_computer_has_key',
    })
    expect(await doc(cli.id)).toMatchObject({ computer: { userId: v.userId, deviceId: own } })
    expect((await doc(cli.id))?.desktop).toBeUndefined()
    expect((await doc(v.phone.id))?.computer).toBeUndefined()
    // Once the person removed that key themselves, the link goes through.
    await devices().deleteOne({ _id: cli.id })
    await linkVaultDevice(v.userId, v.phone.id, own)
    expect(await doc(v.phone.id)).toMatchObject({ desktop: true })
  },
)

test.skipIf(!on)('Desktop linked first: the CLI on that computer reuses its key', async () => {
  const v = await vault()

  await linkVaultDevice(v.userId, v.phone.id, v.own)
  expect(await desktopKey({ userId: v.userId, deviceId: v.own })).toBe(
    (await doc(v.phone.id))!.publicKey,
  )
})

test.skipIf(!on)(
  'with the switch off, no reader is lost and no Box reads with a personal key',
  async () => {
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    const v = await vault()
    const own = await computer(v.userId)
    const cli = await addVaultDevice(v.userId, 'CLI', key(), { userId: v.userId, deviceId: own })

    await expect(linkVaultDevice(v.userId, v.phone.id, v.boxId)).rejects.toMatchObject(refused)
    await expect(linkVaultDevice(v.userId, v.box.id, v.own)).rejects.toMatchObject(refused)
    await expect(linkVaultDevice(v.userId, v.phone.id, own)).rejects.toMatchObject({
      code: 'vault_computer_has_key',
    })
    expect(await doc(v.box.id)).toMatchObject({ computer: { userId: v.userId, deviceId: v.boxId } })
    expect(await doc(cli.id)).toMatchObject({ computer: { userId: v.userId, deviceId: own } })
    expect((await doc(v.phone.id))?.computer).toBeUndefined()
  },
)

test.skipIf(!on)(
  'with the switch off, the link behaves as before for the person’s own computers',
  async () => {
    process.env.MEXERICA_VAULT_APPROVAL_V2 = 'false'
    const v = await vault()
    const joined = await computer(v.userId, { credentialHash: randomUUID() })

    await linkVaultDevice(v.userId, v.phone.id, randomUUID())
    await linkVaultDevice(v.userId, v.phone.id, joined)
    await linkVaultDevice(v.userId, v.phone.id, v.own)
    expect(await doc(v.phone.id)).toMatchObject({ desktop: true })
    await expect(linkVaultDevice(v.userId, randomUUID(), v.own)).rejects.toMatchObject({
      code: 'not_found',
    })
  },
)

for (const v2 of ['true', 'false'])
  test.skipIf(!on)(
    `a retired Box takes no link once its row is gone (approval ${v2})`,
    async () => {
      process.env.MEXERICA_VAULT_APPROVAL_V2 = v2
      const v = await vault()

      await agentDevices().deleteOne({ userId: v.userId, deviceId: v.boxId })
      await db()
        .collection('agent_devices_forgotten')
        .insertOne({ userId: v.userId, deviceId: v.boxId, vaultRetired: true } as never)
      await expect(linkVaultDevice(v.userId, v.phone.id, v.boxId)).rejects.toMatchObject({
        code: 'vault_devices_changed',
      })
      expect((await doc(v.phone.id))?.computer).toBeUndefined()
    },
  )
