import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { closeDb, connectDb, db } from '@/lib/db'

import { confirmRetryOutput } from './retry-evidence'

const scope = { teamId: 'retry-evidence-team', userId: 'owner', sessionId: 'task' }
const id = 'delegation-task-retry-current'

describe.skipIf(!process.env.TEST_MONGODB_URI)('retry evidence', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await db()
      .collection<{
        _id: string
        teamId: string
        userId: string
        status: string
        steps: {
          sessionId: string
          status: string
          retriedAt: Date
          retryId: string
          retryRespondedAt?: Date
        }[]
        stopRequestedAt?: Date
      }>('mexerica_berga_requests')
      .deleteMany({ teamId: scope.teamId })
    await closeDb()
  })
  test('matches only the active attempt, and ignores stopped or late responses', async () => {
    const rows = db().collection<{
      _id: string
      teamId: string
      userId: string
      status: string
      steps: {
        sessionId: string
        status: string
        retriedAt: Date
        retryId: string
        retryRespondedAt?: Date
      }[]
      stopRequestedAt?: Date
    }>('mexerica_berga_requests')

    await rows.insertOne({
      _id: 'retry-evidence-test',
      ...scope,
      status: 'running',
      steps: [
        { sessionId: scope.sessionId, status: 'running', retriedAt: new Date(), retryId: id },
      ],
    })
    const get = async () => (await rows.findOne({ _id: 'retry-evidence-test' }))!.steps[0]!

    await confirmRetryOutput(scope, 'delegation-task-retry-old')
    expect((await get()).retryRespondedAt).toBeUndefined()
    await rows.updateOne({ _id: 'retry-evidence-test' }, { $set: { stopRequestedAt: new Date() } })
    await confirmRetryOutput(scope, id)
    expect((await get()).retryRespondedAt).toBeUndefined()
    await rows.updateOne({ _id: 'retry-evidence-test' }, { $unset: { stopRequestedAt: '' } })
    await confirmRetryOutput(scope, id)
    expect((await get()).retryRespondedAt).toBeInstanceOf(Date)
  })
})
