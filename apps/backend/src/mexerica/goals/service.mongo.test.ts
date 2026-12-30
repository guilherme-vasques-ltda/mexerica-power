import { createHash } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'

import { removeAccess, seedTeam } from '../workflows/access-test-support'

import { changeGoal, checkGoal, createGoal, findGoal, goalView, sweepGoals } from './service'
import { goals, setupGoalIndexes } from './store'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const scope = { teamId, userId }
const sessionId = `goal-${teamId}`
const now = new Date('2026-12-29T12:00:00Z')
const tasks = () =>
  db().collection<{ _id: string } & Record<string, unknown>>('mexerica_personal_tasks_v1')
const tasksKey = createHash('sha256')
  .update(JSON.stringify([config.auth.publicBaseUrl, teamId, userId]))
  .digest('hex')
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000)

describe.skipIf(!process.env.TEST_MONGODB_URI)('measurable goals', () => {
  beforeAll(async () => {
    await connectDb()
    await setupGoalIndexes()
    await seedTeam(teamId, [userId])
    await agentConversations().insertOne({
      ...scope,
      sessionId,
      title: 'Shipments',
      firstMessage: 'Track orders',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    })
  })
  afterAll(async () => {
    await goals().deleteMany(scope)
    await tasks().deleteOne({ _id: tasksKey })
    await agentConversations().deleteOne({ sessionId })
    await removeAccess(teamId)
    await closeDb()
  })

  test('one observation wins concurrent checks, pauses keep history and expiry does not infer a result', async () => {
    let goal = await createGoal(
      scope,
      {
        sessionId,
        title: 'Shipments',
        source: { kind: 'manual' },
        direction: 'at_most',
        target: 5,
        cadenceMinutes: 1440,
        deadlineAt: at(120),
        timeZone: 'America/Sao_Paulo',
      },
      now,
    )
    const id = goal._id.toHexString()

    await expect(findGoal({ ...scope, userId: new ObjectId().toHexString() }, id)).rejects.toThrow(
      'Goal not found',
    )

    await Promise.all([checkGoal(goal, at(1), 8), checkGoal(goal, at(1), 8)])
    goal = await findGoal(scope, id)
    expect(goal.history).toHaveLength(1)
    expect(goal.lastGood).toMatchObject({ value: 8, by: userId, target: 5 })
    const previous = goal

    goal = await checkGoal(goal, at(1.1), 6)
    expect(goal.lastGood).toMatchObject({ value: 6, at: at(1.1), by: userId })
    await expect(checkGoal(previous, at(1.2), 7)).rejects.toHaveProperty('status', 409)
    goal = await checkGoal(goal, at(1.3), 6)
    expect(goal.history).toHaveLength(2)
    expect(goalView(goal).remaining).toBe(1)
    const paused = await changeGoal(goal, goal.revision, { status: 'paused' }, at(3))

    expect((await checkGoal(paused, at(4), 0)).lastGood?.value).toBe(6)
    await expect(changeGoal(goal, goal.revision, { target: 0 }, at(4))).rejects.toThrow(
      'This goal changed',
    )
    goal = await changeGoal(paused, paused.revision, { status: 'active', target: 4 }, at(5))
    goal = await checkGoal(goal, at(6), 4)
    expect(goal.history.map(({ value, target }) => [value, target])).toEqual([
      [8, 5],
      [6, 5],
      [4, 4],
    ])
    expect(goalView(goal).remaining).toBe(0)
    await sweepGoals(at(120))
    goal = await findGoal(scope, id)
    expect(goal).toMatchObject({
      status: 'expired',
      deadlineVerified: false,
      lastGood: { value: 4 },
    })
    expect(goal.history.at(-1)?.value).toBeNull()
  })
  test('the owner’s list is measured, and a deleted list pauses without destroying its confirmed count', async () => {
    const secret = config.auth.jwtSecret
    const on = config.mexericaPersonalTasks.enabled

    Object.assign(config.auth, { jwtSecret: 'non-production-test-key' })
    Object.assign(config.mexericaPersonalTasks, { enabled: true })
    const listId = 'shipments'
    const items = Array.from({ length: 8 }, (_, index) => ({
      id: `order-${String(index)}`,
      title: 'Order',
      rev: 1,
      listId,
      priority: 'none',
      due: { date: '2026-12-28' },
      completedAt: null,
    }))

    try {
      await tasks().insertOne({
        _id: tasksKey,
        revision: 1,
        userId: new ObjectId(userId),
        teamId: new ObjectId(teamId),
        lists: [{ id: listId, name: 'Shipments', rev: 1 }],
        items,
        receipts: [],
      })
      let goal = await createGoal(
        scope,
        {
          sessionId,
          title: 'Late shipments',
          source: { kind: 'overdue', listId },
          direction: 'at_most',
          target: 5,
          deadlineAt: at(180),
          cadenceMinutes: 60,
          timeZone: 'UTC',
        },
        now,
      )

      expect(goal.lastGood?.value).toBe(8)
      await tasks().updateOne({ _id: tasksKey }, { $set: { items: items.slice(0, 6) } })
      await sweepGoals(at(60))
      goal = await findGoal(scope, goal._id.toHexString())
      expect(goal.lastGood?.value).toBe(6)
      await tasks().updateOne({ _id: tasksKey }, { $set: { lists: [], items: [] } })
      goal = await checkGoal(goal, at(65))
      expect(goal).toMatchObject({ status: 'paused', nextCheckAt: null, lastGood: { value: 6 } })
      expect(goal.history.at(-1)?.value).toBeNull()
      expect(goalView(goal).remaining).toBe(1)
      await tasks().updateOne(
        { _id: tasksKey },
        {
          $set: {
            lists: [{ id: listId, name: 'Shipments', rev: 2 }],
            items: items.slice(0, 5),
          },
        },
      )
      goal = await changeGoal(goal, goal.revision, { status: 'active' }, at(66))
      await sweepGoals(at(180))
      const ended = await findGoal(scope, goal._id.toHexString())

      expect(goalView(ended)).toMatchObject({
        status: 'expired',
        deadlineVerified: true,
        remaining: 0,
      })
      expect(ended.history.map((reading) => reading.value)).toEqual([8, 6, null, 5])
    } finally {
      Object.assign(config.auth, { jwtSecret: secret })
      Object.assign(config.mexericaPersonalTasks, { enabled: on })
    }
  })
})
