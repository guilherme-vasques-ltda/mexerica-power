import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  LINEAR_TASK_REQUEST_MAX,
  parseLinearTaskConfirmation,
  parseLinearTaskPreview,
  singleLinearTaskRequest,
  supportsLinearTask,
  validLinearTaskRequest,
} from '../../../shared/mexerica/linear-task.ts'
import { parseLinearStatus } from '../../../shared/mexerica/linear.ts'

const status = {
  version: 1,
  enabled: true,
  capabilities: {
    accounts: true,
    keys: true,
    oauth: true,
    workspace: true,
    grants: true,
    tools: true,
    projectLinks: false,
    links: true,
  },
  accounts: [],
}
const draft = {
  kind: 'draft',
  draft: 'proof',
  identifier: 'TST-17',
  audience: 'only-you',
  moveIssue: true,
  projects: [{ name: 'Example', id: 'project' }],
  bots: [{ name: 'Helper', id: 'bot' }],
}

test('N-1 Linear status still parses; only the exact linked Task capability enables the action', () => {
  assert.ok(parseLinearStatus(status))
  assert.equal(supportsLinearTask(parseLinearStatus(status)), false)
  for (const linkedTask of [true, 1, 2, null]) {
    const current = parseLinearStatus({
      ...status,
      capabilities: { ...status.capabilities, linkedTask },
    })

    assert.ok(current)
    assert.equal(supportsLinearTask(current), linkedTask === 1)
  }
})

test('preview and confirmation parse their known states without copying unrecognized provider data', () => {
  assert.deepEqual(parseLinearTaskPreview({ ...draft, comments: ['unrecognized'] }), draft)
  assert.equal(parseLinearTaskPreview({ ...draft, audience: 'everyone' }), null)
  assert.equal(parseLinearTaskPreview({ ...draft, moveIssue: false }), null)
  assert.equal(parseLinearTaskPreview({ ...draft, bots: [{ id: '' }] }), null)
  const existing = { kind: 'existing', sessionId: 'task' }
  const started = { kind: 'started', sessionId: 'task', linear: 'uncertain' }

  assert.deepEqual(parseLinearTaskPreview(existing), existing)
  assert.deepEqual(parseLinearTaskConfirmation(existing), existing)
  assert.deepEqual(parseLinearTaskConfirmation(started), started)
  assert.equal(parseLinearTaskConfirmation({ ...started, linear: 'unknown' }), null)
  assert.equal(validLinearTaskRequest(' '), false)
  assert.equal(validLinearTaskRequest('x'.repeat(LINEAR_TASK_REQUEST_MAX)), true)
  assert.equal(validLinearTaskRequest('x'.repeat(LINEAR_TASK_REQUEST_MAX + 1)), false)
})

test('double clicks use one request; a refused attempt releases the control for retry', async () => {
  const runOnce = singleLinearTaskRequest()
  let sends = 0
  const attempt = runOnce(async () => {
    sends++
    throw new Error('refused')
  })
  const refusal = assert.rejects(attempt, /refused/u)

  assert.equal(await runOnce(async () => ++sends), null)
  await refusal
  assert.equal(sends, 1)
  assert.equal(await runOnce(async () => ++sends), 2)
})
