// The first message of a conversation whose Box is paused: what the person or the agent chose for
// it is stored with the conversation, as when the Box is on, before the queue ever runs it.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { clearPendingUserMessages } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { useBoxWake } from '@/lib/test/doubles/box-wake'
import { projects } from '@/mexerica/projects/store'

import { queueForOfflineComputer } from './session-queue-offline'

import type { AgentCredentialAccess } from '@/lib/agent/db'
import type { ProjectDoc } from '@/mexerica/projects/schema'

useBoxWake({ wakeOfflineBox: () => Promise.resolve(true) })

describe.skipIf(!process.env.TEST_MONGODB_URI)('a first message to a paused Box', () => {
  const teamId = new ObjectId().toHexString()
  const userId = new ObjectId().toHexString()
  const projectId = randomUUID()
  const runtimeId = `local_${userId}_${randomUUID()}`
  const redis = config.redis.enabled

  beforeAll(async () => {
    config.redis.enabled = false
    await connectDb()
    await projects().insertOne({
      _id: projectId,
      teamId,
      createdBy: userId,
      visibility: 'private',
      memberIds: [],
    } as unknown as ProjectDoc)
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await projects().deleteOne({ _id: projectId })
    config.redis.enabled = redis
    await closeDb()
  })

  async function send(body: Record<string, unknown>, credentialAccess?: AgentCredentialAccess) {
    const sessionId = randomUUID()
    const message = {
      id: randomUUID(),
      role: 'user' as const,
      parts: [{ type: 'text' as const, text: 'Bom dia' }],
    }

    expect(
      await queueForOfflineComputer(
        new AppError(409, 'runtime_offline', 'offline', { runtimeId, runtimeLabel: 'Box' }),
        {
          teamId,
          body: { id: sessionId, messages: [message], runtimeId, ...body },
          conversation: null,
          runOwnerUserId: userId,
          userId,
          streamId: randomUUID(),
          readOnlyResume: false,
          clientView: [message],
          context: { locale: 'pt-BR', localTools: false },
          credentialAccess,
        },
      ),
    ).toBeNull()
    expect((await listPendingUserMessages(userId, sessionId)).map(({ id }) => id)).toEqual([
      message.id,
    ])
    await clearPendingUserMessages(userId, sessionId)

    return await agentConversations().findOne({ sessionId })
  }

  test('keeps the folder and the project it was opened in', async () => {
    const opened = await send({
      workspace: { kind: 'folder', path: '/data/home/site' },
      mexericaProjectId: projectId,
    })

    expect(opened?.workspace).toEqual({ kind: 'folder', path: '/data/home/site', runtimeId })
    expect(opened?.mexericaProjectId).toBe(projectId)
  })

  test('keeps the list of connections, also an empty one, before its first turn', async () => {
    const none = { integrationIds: [] } as unknown as AgentCredentialAccess

    expect((await send({}, none))?.credentialAccess).toEqual(none)
  })
})
