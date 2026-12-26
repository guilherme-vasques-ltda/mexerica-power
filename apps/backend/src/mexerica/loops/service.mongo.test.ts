// Loops against a real MongoDB: each check is a reminder, the sweep follows it and schedules the
// next, and the limits, the scope and the token count are query semantics. Runs when
// TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { deliverDueReminders } from '@/lib/agent/reminder-delivery'
import { reminders, setupReminderIndexes } from '@/lib/agent/reminders'
import { agentTokenUsage } from '@/lib/agent/token-usage-db'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { advanceLoops, CHECK_TURN_SOURCE, countLoopTokens } from './advance'
import { advanceMergeAlarm } from './merge-event'
import { checkMerge } from './merge'
import { MAX_LOOPS_PER_BOT } from './policy'
import { listLoops, pauseLoop, removeLoop, resumeLoop, scheduleLoop, settleLoop } from './service'
import { loops, setupLoopIndexes } from './store'

const userId = new ObjectId().toHexString()
const strangerId = new ObjectId().toHexString()
const teamId = new ObjectId()
const team = teamId.toHexString()
const sessionId = `loop-test-${team}`
const otherSession = `${sessionId}-other`
const T0 = new Date('2026-12-17T21:00:00.000Z')
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000)
const owner = { userId, teamId: team }

const schedule = (request: Record<string, unknown> = {}, session = sessionId, now = T0) =>
  scheduleLoop(
    {
      ...owner,
      sessionId: session,
      requestedBy: userId,
      request: { reason: 'PR merge', check: 'Is PR 12 merged?', ...request },
    },
    now,
  )

/** The reminders' sweep handed the pending check to the conversation. */
async function deliver(reminderId: string | undefined, at: Date) {
  await reminders().updateOne(
    { _id: new ObjectId(reminderId) },
    { $set: { status: 'delivered', dispatchedAt: at, ackedAt: at, attempts: 1 } },
  )
}

const reload = async (id: ObjectId) => (await loops().findOne({ _id: id }))!

describe.skipIf(!process.env.TEST_MONGODB_URI)('Loops', () => {
  beforeAll(async () => {
    await connectDb()
    await setupReminderIndexes()
    await setupLoopIndexes()
    await teams().insertOne({
      _id: teamId,
      name: 'loop-test',
      avatarUrl: '',
      ownerID: new ObjectId(userId),
      contactEmails: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      members: [{ userId: new ObjectId(userId), role: 'ADMIN', joinedAt: new Date() }],
    } as never)
    for (const id of [sessionId, otherSession])
      await agentConversations().insertOne({
        sessionId: id,
        teamId: team,
        userId,
        title: id,
        firstMessage: 'hi',
        messageCount: 0,
        createdAt: new Date(),
        lastActiveAt: new Date(),
      } as never)
  })
  beforeEach(async () => {
    await loops().deleteMany({ teamId: team })
    await reminders().deleteMany({ userId })
    await agentTokenUsage().deleteMany({ sessionId: { $in: [sessionId, otherSession] } })
  })
  afterAll(async () => {
    await loops().deleteMany({ teamId: team })
    await reminders().deleteMany({ userId })
    await agentTokenUsage().deleteMany({ sessionId: { $in: [sessionId, otherSession] } })
    await agentConversations().deleteMany({ sessionId: { $in: [sessionId, otherSession] } })
    await agentMessages().deleteMany({ sessionId })
    await teams().deleteOne({ _id: teamId })
    await closeDb()
  })

  const url = 'https://github.com/demo/site/pull/42'

  async function follow(maxChecks = 8) {
    const link = {
      id: 'pr42',
      key: 'github/22/42',
      integrationId: '22',
      provider: 'github',
      resourceId: '42',
      number: 42,
      title: 'Example',
      url,
      state: 'open',
      linkedAt: T0.toISOString(),
    } as const

    await agentConversations().updateOne(
      { sessionId },
      { $set: { generalAccess: 'none', linkedResources: [link] } },
    )

    return scheduleLoop(
      {
        ...owner,
        sessionId,
        agentCaller: true,
        requestedBy: userId,
        locale: 'pt-BR',
        request: { reason: 'PR 42', check: 'Tell me when merged', mergeUrl: url, maxChecks },
      },
      T0,
    )
  }
  const alarmOf = async (loop: { reminderId?: string }) =>
    (await reminders().findOne({ _id: new ObjectId(loop.reminderId) }))!

  test('a linked PR retries without a model, saves the merge once and stops, including after restart', async () => {
    const loop = await follow()

    expect((await follow())._id).toEqual(loop._id)
    expect(await reminders().countDocuments({ sessionId })).toBe(1)
    const first = await alarmOf(loop)

    expect(first.dedupeKey).toStartWith('loop-merge-')
    await checkMerge(first, minutes(15), async () => 'open')
    await advanceLoops(minutes(15))
    const next = await reload(loop._id)

    expect(next).toMatchObject({ gateSkips: 1, checks: 0, tokens: 0, nextCheckAt: minutes(30) })
    const due = await alarmOf(next)
    const completed = await checkMerge(due, minutes(30), async () => 'merged')

    expect(completed?.text).toBe('PR #42 · Merge concluído')
    const pushes: string[] = []

    for (const minute of [30, 60]) {
      await deliverDueReminders(minutes(minute), (_users, notice) => {
        pushes.push(notice.body)
      })
      await advanceLoops(minutes(minute))
    }
    expect(pushes).toEqual([completed!.text])
    expect(
      await agentMessages().countDocuments({
        sessionId,
        messageId: 'reminder-' + due._id.toHexString(),
      }),
    ).toBe(1)
    expect((await reload(loop._id)).status).toBe('resolved')
    expect(await reminders().countDocuments({ sessionId, status: 'pending' })).toBe(0)
  })
  test('only an authorized linked event advances one alarm, an inconclusive lookup keeps the timer', async () => {
    const loop = await follow(1)
    const here = { ...owner, sessionId }
    const when = minutes(2)

    await advanceMergeAlarm({ ...here, userId: strangerId }, 'pr42', 'a', when)
    await advanceMergeAlarm(here, 'different', 'a', when)
    expect((await alarmOf(loop)).nextAttemptAt).toEqual(minutes(15))
    await Promise.all(['a', 'a'].map((id) => advanceMergeAlarm(here, 'pr42', id, when)))
    expect((await alarmOf(loop)).nextAttemptAt).toEqual(when)
    expect(await checkMerge(await alarmOf(loop), when, async () => 'unknown')).toBeNull()
    await advanceMergeAlarm(here, 'pr42', 'a', minutes(3))
    expect((await alarmOf(loop)).nextAttemptAt).toEqual(minutes(15))
    expect((await reload(loop._id)).status).toBe('active')
    await advanceMergeAlarm(here, 'pr42', 'b', minutes(4))
    const alarm = await alarmOf(loop)
    const results = await Promise.all(
      [4, 15].map((minute) => checkMerge(alarm, minutes(minute), async () => 'merged')),
    )

    expect(results.filter(Boolean)).toHaveLength(1)
    const replies: string[] = []

    for (const n of [15, 30])
      await deliverDueReminders(minutes(n), (_, notice) => replies.push(notice.body))
    expect(replies).toEqual(['PR #42 · Merge concluído'])
    expect(
      await agentMessages().countDocuments({
        sessionId,
        messageId: 'reminder-' + alarm._id.toHexString(),
      }),
    ).toBe(1)
  })
  test('a check at a specific time stays separate and never runs early on a webhook', async () => {
    await follow()
    const loop = await scheduleLoop(
      {
        ...owner,
        sessionId,
        requestedBy: userId,
        agentCaller: true,
        request: { reason: 'PR 42', check: 'Status', mergeUrl: url, inMinutes: 20, maxChecks: 1 },
      },
      T0,
    )

    await advanceMergeAlarm({ ...owner, sessionId }, 'pr42', 'evt', minutes(4))
    expect((await alarmOf(loop)).nextAttemptAt).toEqual(minutes(20))
  })
  test('lost privacy blocks both a lookup and delivery of an already saved result', async () => {
    const loop = await follow()
    const due = await alarmOf(loop)

    await checkMerge(due, minutes(15), async () => 'merged')
    await agentConversations().updateOne({ sessionId }, { $set: { generalAccess: 'view' } })
    await deliverDueReminders(minutes(20), () => {
      throw new Error('unexpected push')
    })
    expect((await alarmOf(loop)).status).toBe('cancelled')
    expect(
      await agentMessages().countDocuments({
        sessionId,
        messageId: 'reminder-' + due._id.toHexString(),
      }),
    ).toBe(0)
  })

  test('unlinked URLs fail, and a cancellation during a lookup wins', async () => {
    await expect(schedule({ mergeUrl: url + '1' })).rejects.toThrow('exact link')
    const loop = await follow()
    const due = await alarmOf(loop)

    await checkMerge(due, minutes(15), async () => {
      await removeLoop(owner, loop._id.toHexString(), minutes(15))

      return 'merged'
    })
    expect((await reload(loop._id)).status).toBe('cancelled')
    expect((await alarmOf(loop)).status).toBe('cancelled')
  })
  for (const state of ['open', 'closed', 'error'])
    test('last check never reports a merge on ' + state, async () => {
      const loop = await follow(1)
      const end = await checkMerge(await alarmOf(loop), minutes(15), async () => {
        if (state === 'error') throw new Error('offline')

        return state
      })

      expect(end?.text).not.toContain('Merge concluído')
      expect(end?.kind).toBe('text')
      expect((await reload(loop._id)).status).toBe(state === 'closed' ? 'resolved' : 'exhausted')
    })

  test('scheduling puts the first check in the conversation as an alarm it set itself', async () => {
    const loop = await schedule({ inMinutes: 30 })
    const reminder = await reminders().findOne({ _id: new ObjectId(loop.reminderId) })

    expect(loop.status).toBe('active')
    expect(loop.nextCheckAt).toEqual(minutes(30))
    expect(reminder).toMatchObject({
      sessionId,
      kind: 'alarm',
      createdBy: 'conversation',
      status: 'pending',
      dueAt: minutes(30),
    })
    expect(reminder!.text).toContain(`Loop ${loop._id.toHexString()}, check 1 of at most 8`)
  })

  test('an unsettled check is followed by the next, waiting longer each time, until the last', async () => {
    const loop = await schedule({ inMinutes: 15, maxChecks: 3 })

    await deliver(loop.reminderId, minutes(15))
    expect(await advanceLoops(minutes(16))).toBe(1)
    let now = await reload(loop._id)

    expect(now.checks).toBe(1)
    expect(now.wakes.map((wake) => wake.at)).toEqual([minutes(15)])
    expect(now.nextCheckAt).toEqual(minutes(31))
    expect(now.reminderId).not.toBe(loop.reminderId)

    await deliver(now.reminderId, minutes(31))
    await advanceLoops(minutes(32))
    now = await reload(loop._id)
    expect(now.nextCheckAt).toEqual(minutes(92))
    const last = await reminders().findOne({ _id: new ObjectId(now.reminderId) })

    expect(last!.text).toContain('This is the last check')

    await deliver(now.reminderId, minutes(92))
    await advanceLoops(minutes(93))
    now = await reload(loop._id)
    expect(now).toMatchObject({ status: 'exhausted', checks: 3 })
    expect(now.reminderId).toBeUndefined()
    expect(now.expireAt).toBeInstanceOf(Date)
  })

  test('a second sweep over the same delivery counts it once', async () => {
    const loop = await schedule()

    await deliver(loop.reminderId, minutes(15))
    await Promise.all([advanceLoops(minutes(16)), advanceLoops(minutes(16))])
    const now = await reload(loop._id)

    expect(now.checks).toBe(1)
    expect(await reminders().countDocuments({ userId, status: 'pending' })).toBe(1)
  })

  test('the deadline ends the loop even with checks left', async () => {
    const loop = await schedule({ inMinutes: 50, deadlineHours: 1 })

    await deliver(loop.reminderId, minutes(50))
    await advanceLoops(minutes(51))
    let now = await reload(loop._id)

    expect(now.nextCheckAt).toEqual(minutes(60))
    await deliver(now.reminderId, minutes(60))
    await advanceLoops(minutes(60))
    now = await reload(loop._id)
    expect(now.status).toBe('exhausted')
  })

  test('settling takes back the pending check and repeats safely', async () => {
    const loop = await schedule()
    const id = loop._id.toHexString()
    const done = await settleLoop({ ...owner, sessionId }, id, 'done', 'merged', minutes(1))

    expect(done).toMatchObject({ status: 'resolved', outcome: 'merged' })
    expect((await reminders().findOne({ _id: new ObjectId(loop.reminderId) }))!.status).toBe(
      'cancelled',
    )
    expect((await settleLoop({ ...owner, sessionId }, id, 'done', undefined)).status).toBe(
      'resolved',
    )
    await expect(settleLoop({ ...owner, sessionId }, id, 'cancelled', undefined)).rejects.toThrow(
      'already ended',
    )
    await advanceLoops(minutes(2))
    expect((await reload(loop._id)).status).toBe('resolved')
  })

  test('a Bot settles only its own conversation’s loops, and nobody else’s', async () => {
    const loop = await schedule()
    const id = loop._id.toHexString()

    await expect(
      settleLoop({ ...owner, sessionId: otherSession }, id, 'done', undefined),
    ).rejects.toThrow('Loop not found')
    await expect(
      settleLoop({ userId: strangerId, teamId: team }, id, 'done', undefined),
    ).rejects.toThrow('Loop not found')
    expect(await listLoops({ userId: strangerId, teamId: team })).toHaveLength(0)
    expect(await listLoops({ ...owner, sessionId: otherSession })).toHaveLength(0)
    expect(await listLoops(owner)).toHaveLength(1)
  })

  test('a conversation holds at most the Bot limit of open loops', async () => {
    for (let i = 0; i < MAX_LOOPS_PER_BOT; i += 1) await schedule()
    await expect(schedule()).rejects.toThrow('open loops')
    await schedule({}, otherSession)
  })

  test('a relative request belongs to its message; a replay keeps the original alarm', async () => {
    const ask = (requestId: string, now: Date, mergeUrl?: string) =>
      scheduleLoop(
        {
          ...owner,
          sessionId,
          requestedBy: userId,
          agentCaller: true,
          requestId,
          request: {
            reason: 'Review',
            check: 'Check status',
            inMinutes: 45,
            maxChecks: 1,
            mergeUrl,
          },
        },
        now,
      )

    await follow()
    for (const link of [undefined, url]) {
      const a = await ask('first', T0, link)

      expect((await ask('first', minutes(1), link))._id).toEqual(a._id)
      await removeLoop(owner, a._id.toHexString(), minutes(2))
      await expect(ask('first', minutes(3), link)).rejects.toMatchObject({ code: 'loop_ended' })
      const b = await ask('second', minutes(2), link)

      expect(b._id).not.toEqual(a._id)
      expect(b.nextCheckAt).toEqual(minutes(47))
      await pauseLoop(owner, b._id.toHexString(), minutes(4))
      const resumed = await resumeLoop(owner, b._id.toHexString(), minutes(8))

      expect(resumed.nextCheckAt).toEqual(minutes(47))
      expect(resumed.reminderId).not.toBe(b.reminderId)
      expect((await reminders().findOne({ _id: new ObjectId(resumed.reminderId) }))?.status).toBe(
        'pending',
      )
      expect((await reminders().findOne({ _id: new ObjectId(b.reminderId) }))?.status).toBe(
        'cancelled',
      )
    }
  })
  test('pause takes back the check; resume schedules the next one', async () => {
    const loop = await schedule()
    const id = loop._id.toHexString()
    const paused = await pauseLoop(owner, id, minutes(1))

    expect(paused.status).toBe('paused')
    expect(paused.reminderId).toBeUndefined()
    expect((await reminders().findOne({ _id: new ObjectId(loop.reminderId) }))!.status).toBe(
      'cancelled',
    )
    await advanceLoops(minutes(2))
    expect((await reload(loop._id)).status).toBe('paused')
    const resumed = await resumeLoop(owner, id, minutes(60))

    expect(resumed.status).toBe('active')
    expect(resumed.nextCheckAt).toEqual(minutes(75))
    expect((await reminders().findOne({ _id: new ObjectId(resumed.reminderId) }))!.status).toBe(
      'pending',
    )
  })

  test('removing ends the loop, and it stays listed as ended', async () => {
    const loop = await schedule()
    const removed = await removeLoop(owner, loop._id.toHexString(), minutes(1))

    expect(removed.status).toBe('cancelled')
    expect((await listLoops(owner, minutes(2))).map((row) => row.status)).toEqual(['cancelled'])
  })

  test('a check the conversation can no longer receive ends the loop', async () => {
    const loop = await schedule()

    await reminders().updateOne(
      { _id: new ObjectId(loop.reminderId) },
      { $set: { status: 'failed', failureReason: 'gone' } },
    )
    await advanceLoops(minutes(16))
    expect((await reload(loop._id)).status).toBe('cancelled')
  })

  test('each check adds the tokens of the turn it started, once', async () => {
    const loop = await schedule()
    const row = (createdAt: Date, totalTokens: number, turnSource = CHECK_TURN_SOURCE) => ({
      recordId: new ObjectId().toHexString(),
      sessionId,
      userId,
      teamId: team,
      operation: 'agent.turn',
      source: 'agent-runtime' as const,
      kind: 'step_total' as const,
      accounting: 'upstream_reported' as const,
      provider: 'codex',
      modelId: 'm',
      tokens: { totalTokens },
      createdAt,
      turnSource,
    })

    await agentTokenUsage().insertMany([
      row(minutes(14), 999),
      row(minutes(16), 1200, 'app'),
      row(minutes(17), 3000),
      row(minutes(17), 500),
      row(minutes(40), 7000),
    ] as never)
    await deliver(loop.reminderId, minutes(15))
    await advanceLoops(minutes(16))
    expect(await countLoopTokens(minutes(20))).toBe(0)
    expect(await countLoopTokens(minutes(31))).toBe(1)
    expect(await countLoopTokens(minutes(32))).toBe(0)
    const now = await reload(loop._id)

    expect(now.tokens).toBe(3500)
    expect(now.wakes[0]).toMatchObject({ tokens: 3500, counted: true })
  })
})
