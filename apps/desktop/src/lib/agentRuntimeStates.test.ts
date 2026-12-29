import assert from 'node:assert/strict'
import test from 'node:test'

import { selectClientToolDispatch } from '../components/agent/panel/clientToolRequests.ts'

import {
  getRuntimeStates,
  publishRuntimeStates,
  runtimeStateOf,
  subscribeRuntimeStates,
} from './agentRuntimeStates.ts'

import type { Tab } from '../components/agent/panel/model.ts'
import type { RuntimeExecution } from './runtimeExecution.ts'

const request = {
  waitId: 'call-a',
  kind: 'client-tool',
  ref: 'port_forward_start',
  clientTool: {
    toolName: 'port_forward_start',
    input: { command: 'kubectl get pods' },
    streamId: 'stream-a',
  },
  createdAt: 1,
}
const messages = [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'list pods' }] }]
const dispatchFor = (runtimeState: RuntimeExecution | undefined) =>
  selectClientToolDispatch(
    { messages, runtimeState } as unknown as Tab,
    (streamId) => streamId === 'stream-a',
    () => false,
  )

test('a late reading from a retired runtime process never becomes current', () => {
  const session = 'retired-epoch'
  const oldActive: RuntimeExecution = {
    schemaVersion: 2,
    state: 'active',
    epoch: 'process-a',
    revision: 9,
    requests: [request],
  }
  const newIdle: RuntimeExecution = {
    schemaVersion: 2,
    state: 'idle',
    epoch: 'process-b',
    revision: 0,
  }

  publishRuntimeStates([[session, { ...oldActive, requests: [] }]])
  publishRuntimeStates([[session, newIdle]])
  // A detail request or replayed frame started on process A lands after B.
  publishRuntimeStates([[session, oldActive]])

  assert.equal(runtimeStateOf(session), newIdle)
  const tab = {
    sessionId: session,
    streamId: 'stream-a',
    messages: [],
    runtimeState: runtimeStateOf(session),
  } as unknown as Tab

  assert.equal(
    selectClientToolDispatch(
      tab,
      () => true,
      () => false,
    ),
    null,
    'no obsolete client tool is dispatched',
  )
})

test('a resting reading in between does not let the retired process back in', () => {
  const session = 'retired-after-resting'

  publishRuntimeStates([[session, { state: 'active', epoch: 'a', revision: 1 }]])
  publishRuntimeStates([[session, { state: 'dormant', schemaVersion: 2 }]])
  publishRuntimeStates([[session, { state: 'idle', epoch: 'b', revision: 0 }]])
  publishRuntimeStates([[session, { state: 'active', epoch: 'a', revision: 5 }]])

  assert.equal(runtimeStateOf(session)?.epoch, 'b')
})

// A run's frames carry the slash commands only when they change; a snapshot
// without them keeps the list this session already has.
test('a snapshot without commands keeps the ones the session already has', () => {
  const session = 'commands-once'
  const help = [{ name: 'help', description: 'Show help' }]

  publishRuntimeStates([
    [session, { schemaVersion: 2, state: 'active', epoch: 'e', revision: 1, commands: help }],
  ])
  publishRuntimeStates([[session, { schemaVersion: 2, state: 'active', epoch: 'e', revision: 2 }]])

  assert.equal(runtimeStateOf(session)?.revision, 2)
  assert.deepEqual(runtimeStateOf(session)?.commands, help)
})

// Every list poll sends each session's state again: telling readers about an unchanged one
// redrew the sidebar, the panel and the open chat every 4 seconds.
test('a poll that repeats a state tells nobody, and any difference in it still does', () => {
  const session = 'same-again'
  const waiting = (): RuntimeExecution => ({
    schemaVersion: 2,
    state: 'active',
    epoch: 'e',
    revision: 4,
    requests: [structuredClone(request)],
    tools: [{ id: 't', terminal: { terminalId: 'x', output: 'one', status: 'running' } }],
    actions: { send: true, cancel: true, steer: false },
  })
  let told = 0
  const stop = subscribeRuntimeStates(() => told++)
  const publish = (state: RuntimeExecution) => {
    publishRuntimeStates([[session, state]])

    return told
  }

  assert.equal(publish(waiting()), 1)
  const kept = runtimeStateOf(session)
  const all = getRuntimeStates()

  assert.equal(publish(waiting()), 1)
  assert.equal(runtimeStateOf(session), kept)
  assert.equal(getRuntimeStates(), all)

  const changes: Partial<RuntimeExecution>[] = [
    { revision: 5 },
    { revision: 5, tools: [{ id: 't', terminal: { terminalId: 'x', status: 'exited' } }] },
    { revision: 5, tools: [] },
    { revision: 5, requests: undefined },
    { revision: 5, epoch: 'f' },
  ]

  for (const [index, change] of changes.entries()) {
    const next = { ...waiting(), ...change }

    assert.equal(publish(next), index + 2, JSON.stringify(change))
    assert.equal(runtimeStateOf(session), next)
  }
  stop()
})
