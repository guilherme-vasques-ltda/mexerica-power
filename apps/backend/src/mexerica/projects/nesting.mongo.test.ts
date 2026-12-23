// Many moves at once against a real MongoDB. Runs when TEST_MONGODB_URI is set.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'

import { nestInProject } from './nesting'

const team = new ObjectId().toHexString()
const owner = { userId: new ObjectId().toHexString(), teamId: team }

async function conversation(over: Record<string, unknown> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({ sessionId, ...owner, ...over } as never)

  return sessionId
}

const parentOf = async (sessionId: string) =>
  (await agentConversations().findOne({ sessionId }))?.parentSessionId

describe.skipIf(!process.env.TEST_MONGODB_URI)('nesting in Mongo', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: team })
    await closeDb()
  })

  test('a thread stays in its project whatever order the moves land in', async () => {
    for (let round = 0; round < 10; round += 1) {
      const bot = await conversation({ mexericaProjectId: 'p1' })
      const task = await conversation({ parentSessionId: bot })
      const middle = await conversation()
      const moves: [string, string | null][] = [
        [middle, bot],
        [middle, null],
        [task, middle],
      ]

      await Promise.allSettled(
        [...moves, ...moves].map(([id, parent]) => nestInProject(owner, id, parent)),
      )
      const above = await parentOf(task)

      expect(above === bot || (above === middle && (await parentOf(middle)) === bot)).toBe(true)
    }
  }, 60_000)
})
