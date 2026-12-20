import assert from 'node:assert/strict'
import { test } from 'node:test'

import { taskCompletion } from '../../shared/mexerica/task-completion.ts'

type Send = Parameters<typeof taskCompletion>[0]

const undo = {
  type: 'task',
  teamId: 'team',
  sessionId: 'task',
  action: { automaticCompletion: 'undo', completedAt: '2026-01-01T00:00:00.000Z' },
} as const

test('an older server permits no preference or lifecycle writes', async () => {
  const calls: Parameters<Send>[] = []
  const send: Send = async (...args) => {
    calls.push(args)

    return { name: 'Member' }
  }

  assert.deepEqual(await taskCompletion(send, { type: 'set', enabled: true }), { supported: false })
  assert.deepEqual(await taskCompletion(send, undo), { supported: false })
  assert.deepEqual(calls, [
    ['GET', '/auth/me?taskCompletion=true'],
    ['GET', '/auth/me?taskCompletion=true'],
  ])
})

test('false still announces support and the durable actions use the personal routes', async () => {
  const calls: Parameters<Send>[] = []
  const lifecycle = {
    settledAt: null,
    snoozedUntil: null,
    wokeReason: null,
    automaticCompletion: { completedAt: null, never: false },
  }
  const send: Send = async (...args) => {
    calls.push(args)

    return args[0] === 'PUT' ? { lifecycle } : { automaticTaskCompletion: args[0] === 'PATCH' }
  }

  assert.deepEqual(await taskCompletion(send, { type: 'read' }), {
    supported: true,
    enabled: false,
  })
  await taskCompletion(send, { type: 'set', enabled: true })
  assert.deepEqual(await taskCompletion(send, undo), {
    supported: true,
    enabled: false,
    result: { lifecycle },
  })
  assert.deepEqual(calls, [
    ['GET', '/auth/me?taskCompletion=true'],
    ['GET', '/auth/me?taskCompletion=true'],
    ['PATCH', '/auth/me', { automaticTaskCompletion: true }],
    ['GET', '/auth/me?taskCompletion=true'],
    ['PUT', '/agent/conversations/task/lifecycle?teamId=team', undo.action],
  ])
})
