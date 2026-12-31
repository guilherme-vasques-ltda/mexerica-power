// Closing a question rewrites it with an update pipeline, which only a real server runs.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { addInputRequest, resolveInputRequest } from '@/lib/agent/db/pending-decision'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

const SESSION = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const image = { groupId: 'g', fileId: 'f', contentType: 'image/png', alt: 'a' }
const optionDetails = [{ option: 'Blue', image }]
const ask = (id: string, patch: object) =>
  addInputRequest(SESSION, OWNER, {
    id,
    category: 'preference',
    question: 'Which?',
    askedAt: new Date(),
    ...patch,
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)('closing a question with pictures', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertOne({
      sessionId: SESSION,
      userId: OWNER,
      title: 'Pictures',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    })
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: SESSION })
    await closeDb()
  })

  test('the closed record keeps the details, and only where there are some', async () => {
    const questions = [{ question: 'Cover?', options: ['Blue', 'Green'], optionDetails }]

    await ask('one', { options: ['Blue', 'Green'], optionDetails })
    await ask('two', { questions })
    await ask('plain', { questions: [{ question: 'When?' }] })
    for (const id of ['one', 'two', 'plain'])
      expect(await resolveInputRequest(SESSION, OWNER, id)).toBe(true)
    const closed = (await agentConversations().findOne({ sessionId: SESSION }))!
      .closedInputRequests!

    expect(closed[0]).toMatchObject({ id: 'one', optionDetails })
    expect(closed[0]).not.toHaveProperty('questions')
    expect(closed[1]).toMatchObject({ id: 'two', questions })
    expect(closed[1]).not.toHaveProperty('optionDetails')
    expect(closed[2]).not.toHaveProperty('questions')
    expect(closed[2]).not.toHaveProperty('optionDetails')
  })
})
