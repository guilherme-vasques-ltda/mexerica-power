import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { createTranscriptionLedgerRoutes } from './ledger-routes'
import { transcriptionLedger } from './store'

import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const person = `person_${randomBytes(6).toString('hex')}`
const erased = `erased_${randomBytes(6).toString('hex')}`
const TOKEN = 'ledger-token-0123456789abcdefghijklmnop'
const on = {
  enabled: true,
  managedKey: 'operator-key',
  ledgerToken: TOKEN,
} as MexericaTranscriptionSettings
let current = on
const ledger = new Hono()
  .route(
    '/',
    createTranscriptionLedgerRoutes(() => current),
  )
  .onError(errorHandler)

const call = async (path: string, init: RequestInit = {}, token = TOKEN) => {
  const response = await ledger.request(path, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  })

  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}
const ids = async () =>
  ((await call('/entries?limit=1000')).body.entries as { id: string; userId: string }[])
    .filter((entry) => entry.userId === person)
    .map((entry) => entry.id)
const read = (list: string[]) =>
  call('/entries/read', { method: 'POST', body: JSON.stringify({ ids: list }) })

describe.skipIf(!mongoEnabled)('the ledger the commercial server reads', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await transcriptionLedger().deleteMany({ userId: { $in: [person, erased] } })
    await db().collection<{ _id: string }>('account_deletion_requests').deleteOne({ _id: erased })
    await closeDb()
  })

  test('only with its token, and only where the operator serves it', async () => {
    expect((await call('/entries', {}, 'wrong')).status).toBe(401)
    expect((await call('/entries', {}, '')).status).toBe(401)
    for (const off of [
      { ...on, enabled: false },
      { ...on, managedKey: undefined },
      { ...on, ledgerToken: undefined },
    ]) {
      current = off
      expect((await call('/entries')).status).toBe(404)
    }
    current = on
    expect((await call('/entries?limit=0')).status).toBe(400)
    expect((await read([])).status).toBe(400)
  })

  test('an entry is served until confirmed, even one written late, and confirmed once', async () => {
    const entry = (id: string, at: string) => ({
      _id: `${person}${id}`,
      userId: person,
      month: '2099-01',
      minutes: 3,
      at: new Date(at),
    })

    await transcriptionLedger().insertMany([
      entry('b', '2099-01-02T00:00:00Z'),
      entry('c', '2099-01-03T00:00:00Z'),
    ])
    expect(await ids()).toEqual([`${person}b`, `${person}c`])
    // Written after the first read, by a server whose clock was behind.
    await transcriptionLedger().insertOne(entry('a', '2099-01-01T00:00:00Z'))
    expect((await read([`${person}b`, `${person}c`])).body).toEqual({ read: 2 })
    expect((await read([`${person}b`])).body).toEqual({ read: 0 })
    expect(await ids()).toEqual([`${person}a`])
  })

  test('an entry of an account whose deletion was asked for is never served', async () => {
    await db()
      .collection<{ _id: string; status: string }>('account_deletion_requests')
      .insertOne({ _id: erased, status: 'pending' })
    await transcriptionLedger().insertOne({
      _id: `${erased}late`,
      userId: erased,
      month: '2099-01',
      minutes: 4,
      at: new Date('2098-12-31T00:00:00Z'),
    })
    const served = (await call('/entries?limit=1000')).body.entries as { userId: string }[]

    expect(served.some((entry) => entry.userId === erased)).toBe(false)
    expect(await transcriptionLedger().countDocuments({ userId: erased })).toBe(0)
  })
})
