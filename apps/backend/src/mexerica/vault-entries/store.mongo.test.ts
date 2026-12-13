// Typed Vault entries against a real MongoDB (MEP-561). Runs when TEST_MONGODB_URI is set, with
// MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'
import {
  MAX_ITEMS,
  addVaultDevice,
  approveVaultDevice,
  listVaultItems,
  putVaultItem,
  removeVaultDevice,
} from '@/lib/vault'
import { VAULT_ENTRIES_TEAM_DATA } from '@/mexerica/team-data/vault-entries-data'

import {
  deleteVaultEntry,
  getVaultEntry,
  listVaultEntries,
  putVaultEntry,
  setupVaultEntryIndexes,
} from './store'

const KEY = Buffer.alloc(32, 1).toString('base64')
const keysFor = (...ids: string[]) =>
  ids.map((deviceId) => ({ deviceId, wrapped: `w-${deviceId}` }))
const fails = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    return error as { status: number; code: string }
  }
  throw new Error('expected a rejection')
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('typed vault entries on a real database', () => {
  beforeAll(async () => {
    await connectDb()
    await setupVaultEntryIndexes()
  })
  afterAll(async () => {
    await closeDb()
  })

  test('an entry moves one revision per write, and a stale or doubled write is refused', async () => {
    const user = randomUUID()
    const laptop = await addVaultDevice(user, 'laptop', KEY)
    const id = randomUUID()
    const write = (body: string, revision: number | null) =>
      putVaultEntry(user, id, { summary: 's', body, keys: keysFor(laptop.id), revision })

    expect(await write('b1', null)).toMatchObject({ id, revision: 1, body: 'b1' })
    // A second "new" write of the same id is a stale one, not an overwrite.
    expect(await fails(write('b0', null))).toMatchObject({
      status: 409,
      code: 'vault_entry_changed',
    })
    expect(await write('b2', 1)).toMatchObject({ revision: 2, body: 'b2' })
    expect(await fails(write('b3', 1))).toMatchObject({ code: 'vault_entry_changed' })
    expect(await getVaultEntry(user, id)).toMatchObject({ revision: 2, body: 'b2' })
    // Two writers of the same revision: one wins, the other is refused.
    const raced = await Promise.allSettled([write('x', 2), write('y', 2)])

    expect(raced.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect((await getVaultEntry(user, id)).revision).toBe(3)
  })

  test('a key goes only to enrolled devices, once each', async () => {
    const user = randomUUID()
    const laptop = await addVaultDevice(user, 'laptop', KEY)
    const phone = await addVaultDevice(user, 'phone', KEY)
    const write = (keys: { deviceId: string; wrapped: string }[]) =>
      putVaultEntry(user, randomUUID(), { summary: 's', body: 'b', keys, revision: null })

    expect(phone.state).toBe('pending')
    for (const keys of [
      keysFor(laptop.id, phone.id),
      keysFor(laptop.id, laptop.id),
      keysFor(randomUUID()),
    ])
      expect(await fails(write(keys))).toMatchObject({ status: 409, code: 'vault_devices_changed' })
    expect(await write(keysFor(laptop.id))).toMatchObject({ revision: 1 })
  })

  test('a list holds summaries and keys, never a body; another person reaches nothing', async () => {
    const user = randomUUID()
    const other = randomUUID()
    const laptop = await addVaultDevice(user, 'laptop', KEY)
    const id = randomUUID()

    const theirs = await addVaultDevice(other, 'theirs', KEY)

    await putVaultEntry(user, id, {
      summary: 's',
      body: 'secret-b',
      keys: keysFor(laptop.id),
      revision: null,
    })
    const listed = await listVaultEntries(user)

    expect(listed).toEqual([
      {
        id,
        revision: 1,
        summary: 's',
        keys: keysFor(laptop.id),
        rekey: false,
        updatedAt: expect.any(String),
      },
    ])
    expect(JSON.stringify(listed)).not.toContain('secret-b')
    expect(await listVaultEntries(other)).toEqual([])
    expect(await fails(getVaultEntry(other, id))).toMatchObject({ status: 404 })
    expect(await fails(deleteVaultEntry(other, id, 1))).toMatchObject({ status: 404 })
    // The same id written by another person is not theirs to take.
    expect(
      await fails(
        putVaultEntry(other, id, {
          summary: 's',
          body: 'b',
          keys: keysFor(theirs.id),
          revision: 1,
        }),
      ),
    ).toMatchObject({ status: 404 })
    expect((await getVaultEntry(user, id)).body).toBe('secret-b')
    // Legacy items never list an entry, and entries never list an item.
    await putVaultItem(user, 'token', 'c', keysFor(laptop.id), null)
    expect((await listVaultItems(user)).map((item) => item.name)).toEqual(['token'])
    expect((await listVaultEntries(user)).map((entry) => entry.id)).toEqual([id])
  })

  test('a delete names the revision it read', async () => {
    const user = randomUUID()
    const laptop = await addVaultDevice(user, 'laptop', KEY)
    const id = randomUUID()

    await putVaultEntry(user, id, {
      summary: 's',
      body: 'b',
      keys: keysFor(laptop.id),
      revision: null,
    })
    await putVaultEntry(user, id, {
      summary: 's',
      body: 'b2',
      keys: keysFor(laptop.id),
      revision: 1,
    })
    expect(await fails(deleteVaultEntry(user, id, 1))).toMatchObject({
      code: 'vault_entry_changed',
    })
    await deleteVaultEntry(user, id, 2)
    expect(await fails(getVaultEntry(user, id))).toMatchObject({ status: 404 })
  })

  test('items and entries share one limit', async () => {
    const user = randomUUID()
    const laptop = await addVaultDevice(user, 'laptop', KEY)
    const now = new Date()

    await db()
      .collection('vault_items')
      .insertMany(
        Array.from({ length: MAX_ITEMS - 1 }, (_, i) => ({
          _id: randomUUID() as never,
          userId: user,
          name: `item-${i}`,
          ciphertext: 'c',
          keys: keysFor(laptop.id),
          createdAt: now,
          updatedAt: now,
        })),
      )
    const write = () =>
      putVaultEntry(user, randomUUID(), {
        summary: 's',
        body: 'b',
        keys: keysFor(laptop.id),
        revision: null,
      })

    await write()
    expect(await fails(write())).toMatchObject({ status: 409, code: 'vault_item_limit' })
    // The legacy item write counts entries too.
    expect(
      await fails(putVaultItem(user, 'one-more', 'c', keysFor(laptop.id), null)),
    ).toMatchObject({
      status: 409,
      code: 'vault_item_limit',
    })
  })

  test('a device leaves the entries it held, and they wait to be sealed again (2b)', async () => {
    const user = randomUUID()
    const laptop = await addVaultDevice(user, 'laptop', KEY)
    const phone = await addVaultDevice(user, 'phone', KEY)

    await approveVaultDevice(user, phone.id)
    const shared = randomUUID()
    const mine = randomUUID()

    await putVaultEntry(user, shared, {
      summary: 's',
      body: 'b',
      keys: keysFor(laptop.id, phone.id),
      revision: null,
    })
    await putVaultEntry(user, mine, {
      summary: 's',
      body: 'b',
      keys: keysFor(laptop.id),
      revision: null,
    })
    await removeVaultDevice(user, phone.id)
    const after = await listVaultEntries(user)
    const byId = new Map(after.map((entry) => [entry.id, entry]))

    // Its wraps are gone, and only the entry it could open waits for a new key.
    expect(byId.get(shared)).toMatchObject({ keys: keysFor(laptop.id), rekey: true })
    expect(byId.get(mine)).toMatchObject({ keys: keysFor(laptop.id), rekey: false })
    // Sealing it again under a new key settles it.
    expect(
      await putVaultEntry(user, shared, {
        summary: 's2',
        body: 'b2',
        keys: keysFor(laptop.id),
        revision: 1,
      }),
    ).toMatchObject({ revision: 2, rekey: false })
  })

  test('the last device an entry is shared with cannot leave (2b)', async () => {
    const user = randomUUID()
    const laptop = await addVaultDevice(user, 'laptop', KEY)
    const phone = await addVaultDevice(user, 'phone', KEY)

    await approveVaultDevice(user, phone.id)
    const id = randomUUID()

    await putVaultEntry(user, id, {
      summary: 's',
      body: 'b',
      keys: keysFor(phone.id),
      revision: null,
    })
    expect(await fails(removeVaultDevice(user, phone.id))).toMatchObject({
      status: 409,
      code: 'vault_last_device',
    })
    expect((await listVaultEntries(user))[0]).toMatchObject({
      keys: keysFor(phone.id),
      rekey: false,
    })
    // Shared with the laptop too, it may go.
    await putVaultEntry(user, id, {
      summary: 's',
      body: 'b',
      keys: keysFor(laptop.id, phone.id),
      revision: 1,
    })
    await removeVaultDevice(user, phone.id)
    expect((await listVaultEntries(user))[0]).toMatchObject({
      keys: keysFor(laptop.id),
      rekey: true,
    })
  })

  test('deleting the account erases its entries and no one else’s', async () => {
    const user = randomUUID()
    const other = randomUUID()
    const mine = await addVaultDevice(user, 'laptop', KEY)
    const theirs = await addVaultDevice(other, 'laptop', KEY)

    await putVaultEntry(user, randomUUID(), {
      summary: 's',
      body: 'b',
      keys: keysFor(mine.id),
      revision: null,
    })
    await putVaultEntry(other, randomUUID(), {
      summary: 's',
      body: 'b',
      keys: keysFor(theirs.id),
      revision: null,
    })
    await VAULT_ENTRIES_TEAM_DATA[0]!.eraseAccount!(user)
    expect(await listVaultEntries(user)).toEqual([])
    expect(await listVaultEntries(other)).toHaveLength(1)
  })
})
