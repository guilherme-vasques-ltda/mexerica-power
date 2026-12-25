import assert from 'node:assert/strict'
import test from 'node:test'

import { pendingClientSideLocalTools, runBelongsToThisClient } from './clientToolPhase.ts'

const localExec = (over: Record<string, unknown> = {}) => ({
  type: 'tool',
  toolName: 'port_forward_start',
  state: 'input-available',
  toolCallId: 'call-1',
  ...over,
})

const assistant = (parts: Record<string, unknown>[]) =>
  [{ role: 'assistant', parts }] as unknown as Parameters<typeof pendingClientSideLocalTools>[0]

test('claims a local tool call the backend left for this machine', () => {
  assert.equal(pendingClientSideLocalTools(assistant([localExec()])).length, 1)
})

test('ignores a call that already ran', () => {
  assert.equal(
    pendingClientSideLocalTools(assistant([localExec({ state: 'output-available' })])).length,
    0,
  )
})

test('ignores server-side tools', () => {
  assert.equal(pendingClientSideLocalTools(assistant([localExec({ toolName: 'bash' })])).length, 0)
})

// The dangerous case: running these here would execute a command the user has
// not approved (and never will, if they deny it).
test('leaves an approval-pending call to the approval dialog', () => {
  assert.equal(
    pendingClientSideLocalTools(assistant([localExec({ approval: { id: 'a1' } })])).length,
    0,
  )
  assert.equal(
    pendingClientSideLocalTools(assistant([localExec({ approval: { id: 'a1', approved: false } })]))
      .length,
    0,
  )
  assert.equal(
    pendingClientSideLocalTools(assistant([localExec({ approval: { id: 'a1', approved: true } })]))
      .length,
    1,
  )
})

test('only looks at the last message, and only when the agent spoke last', () => {
  const messages = [
    { role: 'assistant', parts: [localExec()] },
    { role: 'user', parts: [{ type: 'text', text: 'hi' }] },
  ] as unknown as Parameters<typeof pendingClientSideLocalTools>[0]

  assert.equal(pendingClientSideLocalTools(messages).length, 0)
})

test('a run belongs to the client that started it', () => {
  // The device that started this turn: its own stream is ending, so the
  // pending local tool is its job.
  assert.equal(runBelongsToThisClient({ attachedStreamId: null }, 'stream-a'), true)
  assert.equal(runBelongsToThisClient({}, 'stream-a'), true)
  // A device that attached to another device's run must not run the tool:
  // both would execute the same command.
  assert.equal(runBelongsToThisClient({ attachedStreamId: 'stream-a' }, 'stream-a'), false)
  // A stale marker from an earlier attach cannot block a turn this device
  // starts itself, because that turn has a stream id of its own.
  assert.equal(runBelongsToThisClient({ attachedStreamId: 'stream-a' }, 'stream-b'), true)
})
