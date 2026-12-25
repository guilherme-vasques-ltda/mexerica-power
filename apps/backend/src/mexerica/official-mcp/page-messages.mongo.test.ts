import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { authorizeThreadDelivery, setAgentThreadParent } from '@/lib/agent/thread-bridge'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { pluginMarkedBots } from '../plugins/private-bots'

import { markPage } from './page-rooms'

const teamId = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()

async function conversation(change: object = { avatar: 'base' }) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId: owner,
    teamId,
    title: '',
    firstMessage: '',
    messageCount: 0,
    generalAccess: 'none',
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...change,
  } as never)

  return sessionId
}

const delivers = (sessionId: string, targetSessionId: string) =>
  authorizeThreadDelivery({
    userId: owner,
    teamId,
    sessionId,
    locale: 'en',
    targetSessionId,
  }).then(
    () => true,
    (error: Error) => {
      expect(error.message).toBe('Target must be another conversation you own in this team.')

      return false
    },
  )

describe.skipIf(!process.env.TEST_MONGODB_URI)('Messages between Bots and the page rule', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      members: [{ userId: new ObjectId(owner), role: 'ADMINISTRATOR', joinedAt: new Date() }],
    })
  })

  afterAll(async () => {
    await Promise.all([
      agentConversations().deleteMany({ teamId }),
      pluginMarkedBots().deleteMany({ userId: owner }),
      teams().deleteMany({ _id: new ObjectId(teamId) }),
    ])
    await closeDb()
  })

  test('go only between two under the rule, or two that are not', async () => {
    const [page, held, plain, other] = await Promise.all([
      conversation(),
      conversation(),
      conversation(),
      conversation(),
    ])

    expect(await delivers(plain, page)).toBe(true)
    await markPage({ teamId, userId: owner }, [page, held])
    expect(await delivers(plain, page)).toBe(false)
    expect(await delivers(page, plain)).toBe(false)
    expect(await delivers(page, held)).toBe(true)
    expect(await delivers(held, page)).toBe(true)
    expect(await delivers(plain, other)).toBe(true)
  })

  test('a helper job from before the reading still reports to its Bot, and hears nothing new', async () => {
    const page = await conversation()
    const helper = await conversation({ parentSessionId: page })
    const stranger = await conversation({ parentSessionId: await conversation() })

    expect(await delivers(page, helper)).toBe(true)
    await markPage({ teamId, userId: owner }, [page])
    expect(await delivers(helper, page)).toBe(true)
    expect(await delivers(page, helper)).toBe(false)
    expect(await delivers(stranger, page)).toBe(false)
  })

  test('another Bot nests nothing under a Bot that read a page', async () => {
    const [page, plain, other] = [await conversation(), await conversation(), await conversation()]
    const task = await conversation({})
    const nest = (sessionId: string, threadId: string, parent: string) =>
      setAgentThreadParent({ userId: owner, teamId, sessionId, locale: 'en' }, threadId, parent)

    await markPage({ teamId, userId: owner }, [page])
    await expect(nest(plain, task, page)).rejects.toThrow(
      'Thread must be a conversation you own in this team.',
    )
    expect(await delivers(task, page)).toBe(false)
    expect(await nest(plain, task, other)).toEqual({ threadId: task, parentThreadId: other })
    expect(await nest(page, task, page)).toEqual({ threadId: task, parentThreadId: page })
  })
})
