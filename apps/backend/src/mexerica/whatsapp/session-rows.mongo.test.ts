import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { sealSessionValue, sessionSealKeys } from './session-crypto'
import { mongoSealedRows, whatsappSessionClears, whatsappSessionCollection } from './session-rows'
import { sealedSessionVault } from './session-vault'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const account = `test_${randomBytes(6).toString('hex')}`

describe.skipIf(!mongoEnabled)('WhatsApp sessions with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await whatsappSessionCollection().deleteMany({ account: { $in: [account, `${account}_b`] } })
    await whatsappSessionClears().deleteMany({ _id: { $in: [account, `${account}_b`] } })
    await closeDb()
  })

  test('sealed at rest, replaced in place, removed by key and by account', async () => {
    const keys = sessionSealKeys(randomBytes(32).toString('hex'))
    const vault = sealedSessionVault(mongoSealedRows(), () => keys)

    await vault.write(account, { creds: 'first', 'pre-key:1': 'P' }, 1)
    await vault.write(account, { creds: 'second' }, 2)
    await vault.write(account, { creds: 'late and older' }, 1)
    await vault.write(`${account}_b`, { creds: 'other' }, 1)
    const raw = await whatsappSessionCollection().find({ account }).toArray()

    expect(raw).toHaveLength(2)
    expect(JSON.stringify(raw)).not.toContain('second')
    expect(await vault.read(account, ['creds', 'pre-key:1'])).toEqual({
      creds: 'second',
      'pre-key:1': 'P',
    })
    await vault.write(account, { 'pre-key:1': null }, 3)
    expect(await vault.read(account, ['pre-key:1'])).toEqual({ 'pre-key:1': null })
    await vault.clear(account, 10)
    expect(await whatsappSessionCollection().countDocuments({ account })).toBe(0)
    await vault.write(account, { creds: 'replaced connection' }, 5)
    expect(await vault.read(account, ['creds'])).toEqual({ creds: null })
    await mongoSealedRows().put(
      account,
      'creds',
      sealSessionValue(keys, `mexerica-whatsapp\n${account}\ncreds`, 'stopped halfway'),
      6,
    )
    expect(await whatsappSessionCollection().countDocuments({ account })).toBe(1)
    expect(await vault.read(account, ['creds'])).toEqual({ creds: null })
    expect(await vault.read(`${account}_b`, ['creds'])).toEqual({ creds: 'other' })
  })
})
