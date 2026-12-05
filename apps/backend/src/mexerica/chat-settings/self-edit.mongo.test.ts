import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { fallbackTitle } from '@/lib/agent/title-fallback'
import { closeDb, connectDb } from '@/lib/db'

import { renameUnderCard, selfEditUnderCard } from './self-edit'

import type { AgentConversation } from '@/lib/agent/db'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const owner = new ObjectId().toHexString()
const prefix = `self-edit-${new ObjectId().toHexString()}`
const id = (name: string) => `${prefix}-${name}`
const first = 'please fix the login page'

const on = {
  available: () => true,
  load: (sessionId: string) => agentConversations().findOne({ sessionId }),
  write: async (filter: Record<string, unknown>, set: Record<string, unknown>) =>
    (await agentConversations().updateOne(filter, { $set: set })).matchedCount > 0,
}

describe.skipIf(!mongoEnabled)('Bot self edits under the card, on a real database', () => {
  beforeAll(async () => {
    await connectDb()
    const rows = [
      { sessionId: id('task'), title: 'Old task' },
      { sessionId: id('unnamed'), firstMessage: first, title: fallbackTitle(first) },
      {
        sessionId: id('bot'),
        title: 'Ada',
        avatar: 'base',
        botOnboarding: 'active',
        instructions: 'Review pull requests.',
      },
      { sessionId: id('chat'), kind: 'channel', agentSessionIds: [id('bot')] },
      {
        sessionId: id('group'),
        kind: 'channel',
        agentSessionIds: [id('bot')],
        participantIds: [owner, new ObjectId().toHexString()],
      },
    ]

    await agentConversations().insertMany(
      rows.map((row) => ({ ...row, userId: owner }) as unknown as AgentConversation),
    )
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: { $regex: `^${prefix}` } })
    await closeDb()
  })

  const rename = (sessionId: string, title: string, onlyIfUnnamed = false) =>
    renameUnderCard({ sessionId, userId: owner, teamId: undefined, title, onlyIfUnnamed }, on)
  const titleOf = async (sessionId: string) =>
    (await agentConversations().findOne({ sessionId }))?.title

  test('a task is renamed, a Bot or its chat is not', async () => {
    expect(await rename(id('task'), 'New task')).toEqual({
      session_id: id('task'),
      title: 'New task',
    })
    expect(await titleOf(id('task'))).toBe('New task')
    expect(await rename(id('bot'), 'Grace')).toHaveProperty('error')
    expect(await rename(id('chat'), 'Grace')).toHaveProperty('error')
    expect(await titleOf(id('bot'))).toBe('Ada')
    expect(await rename(id('group'), 'Team room')).toEqual({
      session_id: id('group'),
      title: 'Team room',
    })
    expect(await titleOf(id('group'))).toBe('Team room')
  })

  test('a task that became a Bot after the check is not renamed', async () => {
    const stale = {
      ...on,
      load: async (sessionId: string) => {
        const row = await agentConversations().findOne({ sessionId })

        await agentConversations().updateOne({ sessionId }, { $set: { avatar: 'base' } })

        return row
      },
    }

    expect(
      await renameUnderCard(
        {
          sessionId: id('task'),
          userId: owner,
          teamId: undefined,
          title: 'Sneaky',
          onlyIfUnnamed: false,
        },
        stale,
      ),
    ).toHaveProperty('error')
    expect(await titleOf(id('task'))).toBe('New task')
    await agentConversations().updateOne({ sessionId: id('task') }, { $unset: { avatar: '' } })
  })

  test('naming a task itself still works', async () => {
    expect(await rename(id('unnamed'), 'Login fix', true)).toEqual({
      session_id: id('unnamed'),
      title: 'Login fix',
    })
    expect(await titleOf(id('unnamed'))).toBe('Login fix')
  })

  test('finishing setup keeps instructions the person changed meanwhile', async () => {
    const scope = { sessionId: id('bot'), userId: owner, teamId: undefined }
    const stale = {
      ...on,
      load: async (sessionId: string) => {
        const row = await agentConversations().findOne({ sessionId })

        await agentConversations().updateOne({ sessionId }, { $set: { instructions: 'Newer.' } })

        return row
      },
    }
    const finish = { instructions: 'Review pull requests.', botOnboarding: 'completed' as const }

    expect(await selfEditUnderCard(scope, finish, stale)).toContain('could not be finished')
    expect(await agentConversations().findOne({ sessionId: id('bot') })).toMatchObject({
      instructions: 'Newer.',
      botOnboarding: 'active',
    })
    expect(await selfEditUnderCard(scope, { ...finish, instructions: 'Newer.' }, on)).toEqual({})
    expect(await agentConversations().findOne({ sessionId: id('bot') })).toMatchObject({
      instructions: 'Newer.',
      botOnboarding: 'completed',
    })
  })
})
