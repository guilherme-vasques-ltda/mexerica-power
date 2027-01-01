import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { createPersonalNotesService, ownerKey } from '../personal-notes/store'

import { NOTES_RUN } from './run-notes'

import type { Services } from './run-shared'

const enabled = process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri
const owner = {
  server: 'https://synthetic.invalid',
  userId: crypto.randomUUID(),
  teamId: crypto.randomUUID(),
}
const another = { ...owner, userId: crypto.randomUUID() }
const collection = () => db().collection<{ _id: string }>('mexerica_personal_notes_v1')
const notes = createPersonalNotesService('synthetic')
const read = (id: string) =>
  NOTES_RUN.personal_notes_find(owner, { id }, { notes } as unknown as Services)
const refusal = (id: string) => read(id).catch((error: Error) => error.message)

describe.skipIf(!enabled)('reading one private note by id', () => {
  const [mine, theirs, archived] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]

  beforeAll(async () => {
    if (!/test/i.test(config.mongoDb)) throw new Error('Use a test database')
    await connectDb()
    const row = (of: typeof owner, noteId: string, extra = {}) => ({
      _id: `${ownerKey(of)}:${noteId}`,
      owner: ownerKey(of),
      noteId,
      userId: new ObjectId(),
      title: 'Marca: Aurora',
      body: 'x'.repeat(1_000),
      category: '',
      rev: 1,
      createdAt: new Date(0),
      updatedAt: new Date(0),
      ...extra,
    })

    await collection().insertMany([
      row(owner, mine),
      row(another, theirs),
      row(owner, archived, { archived: true }),
    ])
  })

  afterAll(async () => {
    await collection().deleteMany({
      _id: { $regex: `^(${ownerKey(owner)}|${ownerKey(another)}):` },
    })
    await closeDb()
  })

  test('gives the owner the whole text, and nothing that tells other ids apart', async () => {
    expect(await read(mine)).toMatchObject({ notes: [{ body: 'x'.repeat(1_000) }] })
    const missing = await refusal(crypto.randomUUID())

    expect(await refusal(theirs)).toBe(missing)
    expect(await refusal(archived)).toBe(missing)
  })
})
