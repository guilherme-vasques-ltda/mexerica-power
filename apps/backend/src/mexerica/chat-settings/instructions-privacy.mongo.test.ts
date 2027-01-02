// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { agentConversations } from '@/lib/agent/db/shared'
import { getConversationTranscriptForAgent } from '@/lib/agent/db/transcript-read'
import { closeDb, connectDb } from '@/lib/db'

const teamId = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()
const teammate = new ObjectId().toHexString()
const sessionId = `instructions-privacy-${new ObjectId().toHexString()}`
const brief = 'Private standing brief.'
const read = (viewer: string) => getConversationTranscriptForAgent(viewer, { teamId, sessionId })

describe.skipIf(!process.env.TEST_MONGODB_URI)('read_conversation, on a real database', () => {
  beforeAll(async () => {
    await connectDb()
    await seedActiveTeam(teamId, owner, teammate)
    // A Bot made a Task keeps its instructions and is read by the whole team.
    await agentConversations().insertOne({
      sessionId,
      teamId,
      userId: owner,
      title: 'Former Bot',
      messageCount: 0,
      createdAt: new Date(),
      instructions: brief,
    } as never)
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId })
    await removeTestTeam(teamId)
    await closeDb()
  })

  test("another member's agent reads the conversation without the instructions", async () => {
    const page = await read(teammate)

    expect(page?.conversation.sessionId).toBe(sessionId)
    expect(page?.conversation.instructions).toBeUndefined()
  })

  test("the owner's agent still reads them", async () => {
    expect((await read(owner))?.conversation.instructions).toBe(brief)
  })
})
