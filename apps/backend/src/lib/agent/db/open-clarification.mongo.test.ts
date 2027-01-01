// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { openOrReuseClarification } from './open-clarification'
import {
  addInputRequest,
  listOpenInputRequests,
  updateInputRequest,
  withdrawInputRequest,
  resolveInputRequest,
} from './pending-decision'
import { agentConversations } from './shared'

const owner = new ObjectId().toHexString()
const team = new ObjectId().toHexString()
const scope = { userId: owner, teamId: team, sessionId: `question-${owner}`, turnKey: 'same-turn' }
const question = {
  category: 'preference' as const,
  question: 'Which month should the chart show?',
  body: 'I am choosing the period for the draft.',
  options: ['October', 'November'],
}

const ask = (id: string, fields = question) =>
  openOrReuseClarification(scope, { id, ...fields, askedAt: new Date() })

const mixed = { ...scope, sessionId: `${scope.sessionId}-mixed` }
const group = { ...scope, sessionId: `${scope.sessionId}-group` }

describe.skipIf(!process.env.TEST_MONGODB_URI)('reuse an identical open clarification', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertMany(
      [scope, mixed, group].map((entry) => ({
        ...entry,
        generalAccess: 'none',
        ...(entry === group ? { kind: 'group' } : {}),
        claudeCodePreviewContext: {
          activeTurnKey: scope.turnKey,
          activeTurnOrigin: 'user',
          activeTurnHuman: true,
        },
      })) as never,
    )
  })

  afterAll(async () => {
    await agentConversations().deleteMany({
      sessionId: { $in: [scope.sessionId, mixed.sessionId, group.sessionId] },
    })
    await closeDb()
  })

  test('two calls claim one open card; options, context, answers and withdrawals stay distinct', async () => {
    const [first, second] = await Promise.all([ask('one'), ask('two')])

    expect(first?.requestId).toBe(second?.requestId)
    expect([first?.reused, second?.reused]).toEqual(expect.arrayContaining([false, true]))
    expect(await listOpenInputRequests(scope.sessionId, owner)).toHaveLength(1)
    expect(
      await ask('different-choice', { ...question, options: ['November', 'October'] }),
    ).toEqual({
      requestId: 'different-choice',
      reused: false,
    })
    expect(
      await ask('different-detail', { ...question, body: 'This draft is for billing.' }),
    ).toEqual({
      requestId: 'different-detail',
      reused: false,
    })
    expect(await resolveInputRequest(scope.sessionId, owner, first!.requestId)).toBe(true)
    expect(await ask('after-answer')).toEqual({ requestId: 'after-answer', reused: false })
    expect(await withdrawInputRequest(scope.sessionId, owner, 'after-answer')).toBe(true)
    expect(await ask('after-withdrawal')).toEqual({ requestId: 'after-withdrawal', reused: false })
    expect(
      await updateInputRequest(scope.sessionId, owner, 'after-withdrawal', { body: 'Changed.' }),
    ).toBe(true)
    expect(await ask('after-edit')).toEqual({ requestId: 'after-edit', reused: false })

    for (const changed of [
      { userId: new ObjectId().toHexString() },
      { teamId: new ObjectId().toHexString() },
      { turnKey: 'different-turn' },
    ]) {
      expect(
        await openOrReuseClarification(
          { ...scope, ...changed },
          { id: 'unrelated', ...question, askedAt: new Date() },
        ),
      ).toBeUndefined()
    }
    const history = await agentConversations().findOne({ sessionId: scope.sessionId })

    expect(history?.closedInputRequests?.map((row) => row.id)).toEqual([
      first!.requestId,
      'after-answer',
    ])
  })

  test('a conversation with a shared kind cannot enter the private path', async () => {
    expect(
      await openOrReuseClarification(group, { ...question, id: 'group-card', askedAt: new Date() }),
    ).toBeUndefined()
    expect(await listOpenInputRequests(group.sessionId, owner)).toEqual([])
  })

  test('identical preferences do not consume approvals or requests with attachments', async () => {
    const approval = {
      ...question,
      id: 'approval',
      category: 'approval' as const,
      askedAt: new Date(),
    }
    const attachment = {
      ...question,
      id: 'attachment',
      files: [{ id: 'fixture-file' }] as never,
      askedAt: new Date(),
    }

    await addInputRequest(mixed.sessionId, owner, approval)
    await addInputRequest(mixed.sessionId, owner, attachment)
    expect(await openOrReuseClarification(mixed, approval)).toBeUndefined()
    expect(await openOrReuseClarification(mixed, attachment)).toBeUndefined()

    const ordinary = (id: string) =>
      openOrReuseClarification(mixed, { ...question, id, askedAt: new Date() })
    const [one, two] = await Promise.all([ordinary('ordinary-one'), ordinary('ordinary-two')])

    expect(one?.requestId).toBe(two?.requestId)
    expect((await listOpenInputRequests(mixed.sessionId, owner)).map((row) => row.id)).toEqual([
      'approval',
      'attachment',
      one!.requestId,
    ])
  })
})
