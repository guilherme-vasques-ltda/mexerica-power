// The three flows of lib/vault.mongo.test.ts whose result changes with MEXERICA_VAULT_APPROVAL_V2
// on: the last device that can approve stays (MEP-539). Those tests keep the switch-off result.
import { generateKeyPairSync, randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'
import { createUserSession, findLiveSession } from '@/lib/identity/sessions'
import {
  addVaultDevice,
  approveVaultDevice,
  deleteVaultItem,
  putVaultItem,
  removeVaultDevice,
} from '@/lib/vault'
import { getVaultItemForComputer } from '@/lib/vault-computer'

import { MARKS_BEGAN, vaultAccount } from '@/mexerica/vault-restart/test-account'

import { devices, tieAddedDevice } from './approval'

// Fictional people, devices and sessions in a throwaway database.
const on = !!process.env.TEST_MONGODB_URI

const key = () =>
  generateKeyPairSync('x25519')
    .publicKey.export({ format: 'der', type: 'spki' })
    .subarray(-32)
    .toString('base64')
const wrappedFor = (...ids: string[]) => ids.map((deviceId) => ({ deviceId, wrapped: 'w' }))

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

/** One laptop, enrolled and tied to the session that added it. */
async function laptopVault() {
  const userId = await vaultAccount()
  const laptop = await addVaultDevice(userId, 'Laptop', key())
  const session = (await findLiveSession(await createUserSession(userId), false))!._id.toString()

  await tieAddedDevice(userId, laptop.id, session)

  return { userId, laptop, caller: { sessionId: session } }
}

const put = async (userId: string, name: string, keys: ReturnType<typeof wrappedFor>) => {
  const seen = await db().collection('vault_items').findOne({ userId, name })

  return putVaultItem(
    userId,
    name,
    'c',
    keys,
    (seen?.updatedAt as Date | undefined)?.toISOString() ?? null,
  )
}

test.skipIf(!on)('the last device stays, holding items or not', async () => {
  const v = await laptopVault()

  await put(v.userId, 'token', wrappedFor(v.laptop.id))
  await expect(removeVaultDevice(v.userId, v.laptop.id, v.caller)).rejects.toMatchObject({
    code: 'vault_last_enrolled',
  })
  await deleteVaultItem(v.userId, 'token')
  await expect(removeVaultDevice(v.userId, v.laptop.id, v.caller)).rejects.toMatchObject({
    code: 'vault_last_enrolled',
  })
  expect(await devices().findOne({ _id: v.laptop.id })).toMatchObject({ state: 'enrolled' })
})

test.skipIf(!on)('a computer that reads beside the laptop does not let it go', async () => {
  const v = await laptopVault()
  const box = { userId: v.userId, deviceId: randomUUID() }
  const added = await addVaultDevice(v.userId, 'box', key(), box)

  await approveVaultDevice(v.userId, added.id, v.caller)
  await put(v.userId, 'token', wrappedFor(v.laptop.id, added.id))
  await expect(removeVaultDevice(v.userId, v.laptop.id, v.caller)).rejects.toMatchObject({
    code: 'vault_last_enrolled',
  })
  expect(await devices().findOne({ _id: v.laptop.id })).toMatchObject({ state: 'enrolled' })
  expect((await getVaultItemForComputer(v.userId, box, 'token')).deviceId).toBe(added.id)
})

test.skipIf(!on)(
  'concurrent writes never remove the last approver nor wrap for a device not enrolled',
  async () => {
    const v = await laptopVault()
    const second = await addVaultDevice(v.userId, 'desktop', key())
    const [write, removal] = await Promise.allSettled([
      put(v.userId, 'new', wrappedFor(v.laptop.id)),
      removeVaultDevice(v.userId, v.laptop.id, v.caller),
      approveVaultDevice(v.userId, second.id, v.caller),
    ])

    expect(removal.status).toBe('rejected')
    expect(['vault_last_enrolled', 'vault_busy']).toContain(
      (removal as PromiseRejectedResult).reason.code,
    )
    expect(write.status === 'fulfilled' || write.reason.code === 'vault_busy').toBe(true)
    expect(await devices().findOne({ _id: v.laptop.id })).toMatchObject({ state: 'enrolled' })
    const enrolled = (await devices().find({ userId: v.userId, state: 'enrolled' }).toArray()).map(
      (doc) => doc._id,
    )

    for (const item of await db().collection('vault_items').find({ userId: v.userId }).toArray())
      for (const held of item.keys as { deviceId: string }[])
        expect(enrolled).toContain(held.deviceId)
  },
)
