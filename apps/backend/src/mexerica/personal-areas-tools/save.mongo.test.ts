import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { createPersonalNotesService, ownerKey } from '../personal-notes/store'

import { personalAreasToolModule } from './index'

import type { Services } from './run-shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const enabled = process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri
const ctx = {
  userId: new ObjectId().toHexString(),
  teamId: new ObjectId().toHexString(),
  sessionId: crypto.randomUUID(),
  turnKey: crypto.randomUUID(),
} as PreviewToolContext
const notes = createPersonalNotesService('synthetic')
const stored = () =>
  db()
    .collection('mexerica_personal_notes_v1')
    .find({ owner: ownerKey({ ...ctx, server: config.auth.publicBaseUrl }) })
    .toArray()

describe.skipIf(!enabled)('a note the Agent saves on its own', () => {
  beforeAll(async () => {
    if (!/test/i.test(config.mongoDb)) throw new Error('Use a test database')
    await connectDb()
    const userId = new ObjectId(ctx.userId)

    await db()
      .collection('users')
      .insertOne({ _id: userId, email: `${ctx.userId}@example.test` })
    await db()
      .collection('teams')
      .insertOne({ _id: new ObjectId(ctx.teamId), members: [{ userId }] })
  })
  afterAll(async () => {
    await closeDb()
  })

  test('is stored with the default choices, and the answer says so in words', async () => {
    const module = await personalAreasToolModule(ctx, {
      turn: async () => true,
      area: () => true,
      services: () => ({ notes }) as unknown as Services,
    })
    const answer = await module.handlers(ctx).personal_note_create!({
      title: 'Teste em duplas na oficina',
      body: 'Separar dez minutos para testar a ideia em duplas.',
    })
    const text = JSON.stringify(answer)

    expect(await stored()).toHaveLength(1)
    expect(text).toContain('created')
    expect(text).toContain('This note is saved now')
  })
})
