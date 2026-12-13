import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { draftSteps, readPlan } from '../../src/mexerica/task-plan/contract.ts'

class AtlasHttpError extends Error {
  status: number

  constructor(status: number) {
    super('Test response')
    this.status = status
  }
}

const calls: unknown[] = []
const account = { userId: 'owner' }
const scope = { teamId: 'team', sessionId: 'task:1', userId: 'owner' }
const received = { version: 1, owner: true, canSubmit: true, plan: null }
let status = 200

mock.module('../agent/http.ts', {
  namedExports: {
    AtlasHttpError,
    agentAccount: async () => account,
    callJson: async (...args: unknown[]) => {
      calls.push(args)
      if (status !== 200) throw new AtlasHttpError(status)

      return received
    },
  },
})

const { requestTaskPlan } = await import('./task-plan.ts')

test('a pasted list stays as text on the task route for this account', async () => {
  const steps = draftSteps('  First step  \r\n\n 2. Check <image> \n')
  const change = { action: 'draft' as const, revision: 0, goal: 'Done', steps }
  const route = '/teams/team/mexerica-task-plans/task%3A1'

  assert.deepEqual(steps, ['First step', '2. Check <image>'])
  assert.deepEqual(await requestTaskPlan(scope), received)
  await requestTaskPlan(scope, change)
  assert.deepEqual(calls, [
    ['GET', route, undefined, 15000, account],
    ['POST', route, change, 15000, account],
  ])
})

test('no account changes or path changes can carry a plan request', async () => {
  calls.length = 0
  for (const id of ['/', '..', '.', 'a?b', '%2f', '']) {
    await assert.rejects(requestTaskPlan({ ...scope, teamId: id }))
    await assert.rejects(requestTaskPlan({ ...scope, sessionId: id }))
  }
  await assert.rejects(requestTaskPlan({ ...scope, userId: 'new' }))
  assert.deepEqual(calls, [])
})

test('an older server or unknown response hides the plan, and a conflict is never retried', async () => {
  for (const payload of [null, {}, { ...received, version: 2 }, { ...received, plan: {} }])
    assert.equal(readPlan(payload), null)
  status = 404
  assert.equal(await requestTaskPlan(scope), null)
  calls.length = 0
  status = 409
  assert.equal(await requestTaskPlan(scope, { action: 'approve', revision: 4 }), null)
  assert.equal(calls.length, 1)
})

test('a refused read clears the view and only transient failures allow a retry', async () => {
  for (const code of [401, 403]) {
    status = code
    assert.equal(await requestTaskPlan(scope), 'unavailable')
  }
  for (const code of [408, 429, 500, 503]) {
    status = code
    assert.equal(await requestTaskPlan(scope), 'retry')
  }
  status = 409
  await assert.rejects(
    requestTaskPlan(scope),
    (error) => error instanceof AtlasHttpError && error.status === 409,
  )
})

test('a refused or missing task on save clears the view, but other errors still reject', async () => {
  const change = { action: 'approve' as const, revision: 4 }

  for (const code of [401, 403, 404]) {
    status = code
    assert.equal(await requestTaskPlan(scope, change), 'unavailable')
  }
  status = 500
  await assert.rejects(
    requestTaskPlan(scope, change),
    (error) => error instanceof AtlasHttpError && error.status === 500,
  )
})
