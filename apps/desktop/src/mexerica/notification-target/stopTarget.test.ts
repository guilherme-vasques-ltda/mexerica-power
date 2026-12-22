import assert from 'node:assert/strict'
import test from 'node:test'

import { buildAgentStopNotification } from '../../lib/agentStopNotification.ts'

import type { StopNotificationMessage } from '../../lib/agentStopNotification.ts'

const user: StopNotificationMessage = {
  id: 'u1',
  role: 'user',
  parts: [{ type: 'text', text: 'go' }],
}
const assistant = (id: string | undefined, ...parts: StopNotificationMessage['parts'][number][]) =>
  ({ id, role: 'assistant', parts }) as StopNotificationMessage
const build = (
  outcome: Parameters<typeof buildAgentStopNotification>[0]['outcome'],
  messages: StopNotificationMessage[],
) => buildAgentStopNotification({ outcome, title: 'T', messages }).target

test('a finished turn points at the last assistant message', () => {
  const messages = [user, assistant('a1', { type: 'text', text: 'Done.' })]

  assert.deepEqual(build({ kind: 'finished' }, messages), { kind: 'reply', messageId: 'a1' })
  assert.deepEqual(build({ kind: 'ended-while-closed' }, messages), {
    kind: 'reply',
    messageId: 'a1',
  })
})

test('a turn waiting on an approval points at that call', () => {
  const messages = [
    user,
    assistant(
      'a1',
      { type: 'tool', toolName: 'bash', toolCallId: 'c1', state: 'output-available' },
      { type: 'tool', toolName: 'bash', toolCallId: 'c2', state: 'approval-requested' },
    ),
  ]

  assert.deepEqual(build({ kind: 'finished' }, messages), {
    kind: 'approval',
    toolCallId: 'c2',
    messageId: 'a1',
  })
})

test('a turn waiting on an open question points at that call', () => {
  const messages = [
    assistant('a1', {
      type: 'tool',
      toolName: 'request_user_decision',
      toolCallId: 'q1',
      state: 'input-available',
    }),
  ]

  assert.deepEqual(build({ kind: 'finished' }, messages), {
    kind: 'question',
    toolCallId: 'q1',
    messageId: 'a1',
  })
})

test('a failure points at the failed call, else the last message, else nothing', () => {
  const failedTool = assistant('a1', {
    type: 'tool',
    toolName: 'bash',
    toolCallId: 'c9',
    state: 'output-error',
  })

  assert.deepEqual(build({ kind: 'failed', cause: 'x' }, [user, failedTool]), {
    kind: 'failure',
    toolCallId: 'c9',
  })
  assert.deepEqual(
    build({ kind: 'failed', cause: 'x' }, [assistant('a2', { type: 'text', text: 'hm' })]),
    { kind: 'failure', messageId: 'a2' },
  )
  assert.equal(build({ kind: 'failed', cause: 'x' }, [user]), undefined)
})

test('without ids, or with ids the app would not accept, there is no target', () => {
  assert.equal(
    build({ kind: 'finished' }, [assistant(undefined, { type: 'text', text: 'a' })]),
    undefined,
  )
  assert.equal(
    build({ kind: 'finished' }, [assistant('has space', { type: 'text', text: 'a' })]),
    undefined,
  )
  assert.equal(build({ kind: 'finished' }, []), undefined)
})
