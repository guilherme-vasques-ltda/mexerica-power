import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { projects } from '@/mexerica/projects/store'

import { defaultRelayDeps } from './relay-deps'

import type { AuthVariables } from '@/middleware/auth'

useIdentity({ getTeamMembership: async () => ({ role: 'member' }) as never })

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'the original project is checked again from stored access',
  async () => {
    await connectDb()
    const teamId = new ObjectId().toHexString()
    const userId = new ObjectId().toHexString()
    const owner = new ObjectId().toHexString()
    const [first, second] = [randomUUID(), randomUUID()]
    const sessionId = randomUUID()
    const now = new Date()
    const app = new Hono<{ Variables: AuthVariables }>()
    const ticket = { teamId, sessionId, projectId: first }

    app.onError(errorHandler)
    app.get('/', async (c) => {
      c.set('userId', userId)

      return c.json(
        await defaultRelayDeps.conversation(
          c,
          sessionId,
          c.req.query('resume') ? ticket : undefined,
        ),
      )
    })

    try {
      await projects().insertMany(
        [
          [first, 'Loja'],
          [second, 'Estúdio'],
        ].map(([_id, name]) => ({
          _id: _id!,
          name: name!,
          teamId,
          createdBy: owner,
          visibility: 'members',
          memberIds: [userId],
          createdAt: now,
          updatedAt: now,
          folder: _id!,
          repos: [],
          instructions: '',
          revision: 1,
        })),
      )
      await agentConversations().insertOne({
        teamId,
        sessionId,
        userId,
        title: 'Conversa fictícia',
        firstMessage: '',
        messageCount: 0,
        createdAt: now,
        lastActiveAt: now,
        mexericaProjectId: first,
      })
      const opened = await app.request(`/?teamId=${teamId}`)

      expect(await opened.json()).toMatchObject({ projectId: first, destination: 'Loja' })
      expect((await app.request('/?resume=1')).status).toBe(200)

      await projects().updateOne({ _id: first }, { $set: { memberIds: [] } })
      expect((await app.request('/?resume=1')).status).toBe(404)
      expect((await app.request(`/?teamId=${teamId}`)).status).toBe(404)

      await agentConversations().updateOne({ sessionId }, { $set: { mexericaProjectId: second } })
      expect((await app.request('/?resume=1')).status).toBe(404)
      const newCall = await app.request(`/?teamId=${teamId}`)

      expect(await newCall.json()).toMatchObject({ projectId: second, destination: 'Estúdio' })
    } finally {
      await agentConversations().deleteMany({ teamId })
      await projects().deleteMany({ teamId })
      await closeDb()
    }
  },
)
