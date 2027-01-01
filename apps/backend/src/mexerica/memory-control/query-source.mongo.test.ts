import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { users } from '@/lib/identity/shared'
import { LEGAL_PRIVACY_VERSION } from '@/mexerica/legal-consent/store'

import { searchMayLeave } from './query-source'

const _id = new ObjectId()
const userId = _id.toHexString()
const teamId = new ObjectId().toHexString()
const sessionId = crypto.randomUUID()
const now = new Date()
const ask = (query = 'onde prefiro anotar projetos') =>
  searchMayLeave({ userId, teamId }, sessionId, query)

async function clear() {
  await users().deleteMany({ _id })
  await agentConversations().deleteMany({ sessionId })
  await agentMessages().deleteMany({ sessionId })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('what a memory search may send', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
  })
  beforeEach(async () => {
    await clear()
    await users().insertOne({
      _id,
      name: userId,
      username: userId,
      email: `${userId}@example.invalid`,
      language: 'en',
      avatarURL: '',
      legalConsent: {
        privacy: {
          version: LEGAL_PRIVACY_VERSION,
          accepted: true,
          acceptedAt: now,
          updatedAt: now,
        },
      },
      createdAt: now,
      updatedAt: now,
    })
    await agentConversations().insertOne({
      userId,
      teamId,
      sessionId,
      title: 'App task',
      firstMessage: '',
      messageCount: 2,
      createdAt: now,
      lastActiveAt: now,
      metadata: { source: 'app' },
      generalAccess: 'none',
    })
    await agentMessages().insertMany(
      (
        [
          ['user', 'Onde prefiro anotar os projetos?'],
          ['assistant', 'O e-mail fala da Marina.'],
        ] as const
      ).map(([role, text], index) => ({
        userId,
        sessionId,
        messageId: crypto.randomUUID(),
        index,
        role,
        parts: [{ type: 'text', text }],
        ...(role === 'user' && {
          metadata: {
            version: 1 as const,
            sender: { type: 'user' as const, id: userId, displayName: 'Owner' },
            source: 'nuphos' as const,
            sentAt: now.toISOString(),
          },
        }),
        createdAt: now,
        updatedAt: now,
      })),
    )
  })
  afterAll(async () => {
    await clear()
    await closeDb()
  })

  test('only words the person typed, never what the Agent read', async () => {
    expect(await ask()).toBe(true)
    expect(await ask('onde prefiro anotar projetos da Marina')).toBe(false)
  })

  test('nothing from a conversation that read the person’s Chrome', async () => {
    await agentConversations().updateOne({ sessionId }, { $set: { mexericaChromeReadAt: now } })
    expect(await ask()).toBe(false)
  })

  test('nothing before the person accepts the Privacy Policy in force', async () => {
    await users().updateOne({ _id }, { $set: { 'legalConsent.privacy.version': '2026-12-28.2' } })
    expect(await ask()).toBe(false)
    await users().updateOne({ _id }, { $unset: { legalConsent: '' } })
    expect(await ask()).toBe(false)
  })

  test('nothing after the person withdrew the AI permission', async () => {
    await users().updateOne(
      { _id },
      { $set: { aiConsent: { version: '2026-12-30', accepted: false, updatedAt: now } } },
    )
    expect(await ask()).toBe(false)
  })
})
