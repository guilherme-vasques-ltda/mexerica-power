import { randomUUID } from 'node:crypto'

import { expect, spyOn, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'
import { addVaultDevice, approveVaultDevice, putVaultItem, removeVaultDevice } from '@/lib/vault'

import * as entries from './legacy-link'
import { putVaultEntry } from './store'

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a failed removal keeps every reader and a retry completes the same operation',
  async () => {
    await connectDb()
    const userId = randomUUID()
    const entry = randomUUID()
    const key = Buffer.alloc(32, 1).toString('base64')
    const classic = db().collection('vault_items')
    const typed = db().collection('mexerica_vault_entries')
    const devices = db().collection<{ _id: string; userId: string }>('vault_devices')
    const drop = entries.dropEntryKeys
    const failure = spyOn(entries, 'dropEntryKeys').mockImplementationOnce(async (...args) => {
      await drop(...args)
      throw new Error('cancel before commit')
    })

    try {
      const keep = await addVaultDevice(userId, 'First', key)
      const pending = await addVaultDevice(userId, 'Second', key)
      const leaving = await approveVaultDevice(userId, pending.id)
      const keys = [keep, leaving].map(({ id }) => ({ deviceId: id, wrapped: 'fixture' }))

      await putVaultItem(userId, 'item', 'fixture', keys, null)
      await putVaultEntry(userId, entry, {
        summary: 'fixture',
        body: 'fixture',
        keys,
        revision: null,
      })
      await expect(removeVaultDevice(userId, leaving.id)).rejects.toThrow('cancel before commit')
      expect(await devices.countDocuments({ userId })).toBe(2)
      expect((await classic.findOne({ userId }))?.keys).toEqual(keys)
      expect((await typed.findOne({ userId }))?.keys).toEqual(keys)
      expect((await typed.findOne({ userId }))?.rekey).not.toBe(true)
      failure.mockRestore()
      await removeVaultDevice(userId, leaving.id)
      expect(await devices.countDocuments({ userId })).toBe(1)
      expect(await devices.findOne({ _id: keep.id, userId })).not.toBeNull()
      expect((await classic.findOne({ userId }))?.keys).toEqual([keys[0]])
      expect(await typed.findOne({ userId })).toMatchObject({ keys: [keys[0]], rekey: true })
      await expect(removeVaultDevice(userId, leaving.id)).rejects.toMatchObject({ status: 404 })
      await expect(removeVaultDevice(userId, keep.id)).rejects.toMatchObject({ status: 409 })
      expect(await devices.findOne({ _id: keep.id, userId })).not.toBeNull()
    } finally {
      failure.mockRestore()
      for (const collection of [devices, classic, typed]) await collection.deleteMany({ userId })
      await closeDb()
    }
  },
)
