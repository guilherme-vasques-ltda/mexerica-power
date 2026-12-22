import assert from 'node:assert/strict'
import { test } from 'node:test'

import { liveLine } from './liveLine.ts'
import { normalizePlan } from './plan.ts'
import { readWorkPlan, workView } from './workModel.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

const active = (fields: Partial<RuntimeExecution> = {}): RuntimeExecution => ({
  state: 'active',
  ...fields,
})
const steps = [
  { content: 'Read the contract', status: 'completed', callId: 'call-1' },
  { content: 'Check the numbers', status: 'in_progress' },
  { content: 'Write the summary', status: 'pending' },
  { content: 'Call Rui', status: 'skipped' },
  { content: 'Send it', status: 'pending' },
]
const read = (fields: Record<string, unknown>) => readWorkPlan({ plan: { steps, ...fields } })
const texts = (items: { text: string }[] | undefined) => items?.map((item) => item.text)

test('a running turn splits its list into done, now and next, in the order it was written', () => {
  const view = workView(read({ running: true, actions: 7 }), active())

  assert.equal(view?.state, 'working')
  assert.deepEqual(texts(view.done), ['Read the contract', 'Call Rui'])
  assert.equal(view.doneCount, 1)
  assert.equal(view.done[0].callId, 'call-1')
  assert.deepEqual(texts(view.now), ['Check the numbers'])
  assert.deepEqual(texts(view.next), ['Write the summary', 'Send it'])
  assert.equal(view.total, 4)
  assert.equal(view.actions, undefined)
})

test('several steps in progress are all now', () => {
  const plan = readWorkPlan({
    plan: {
      running: true,
      steps: steps.map((step) => ({ ...step, status: 'in_progress' })),
    },
  })

  assert.equal(workView(plan, active())?.now.length, 5)
})

test('once the turn ends nothing is now: what was in progress is still to do, and it is paused', () => {
  const view = workView(read({ running: false, message: { id: 'a1', index: 4 } }), undefined)

  assert.equal(view?.state, 'paused')
  assert.deepEqual(view.now, [])
  assert.deepEqual(texts(view.next), ['Check the numbers', 'Write the summary', 'Send it'])
})

test('a list with every counted step done is completed', () => {
  const plan = readWorkPlan({
    plan: { running: false, steps: [steps[0], steps[3]], message: { id: 'a1', index: 4 } },
  })

  assert.equal(workView(plan, { state: 'idle' })?.state, 'completed')
})

test('a running turn without a list says how far it got and never borrows the last list', () => {
  const plan = read({ running: true, earlier: true, actions: 3, message: { id: 'a1', index: 4 } })
  const view = workView(plan, active())

  assert.equal(view?.actions, 3)
  assert.equal(view.total, 0)
  assert.deepEqual([view.done, view.now, view.next], [[], [], []])
  // A read from before the turn began is not the turn's either.
  assert.equal(workView(read({ running: false }), active())?.total, 0)
})

test('at rest a list from before the last turn is said to be from an earlier reply', () => {
  assert.equal(workView(read({ running: false, earlier: true }), undefined)?.earlier, true)
})

test('a turn held on a question waits for the person instead of working', () => {
  const asking = active({ requests: [{ waitId: 'w', kind: 'input', createdAt: 1 }] })

  assert.equal(workView(read({ running: true }), asking)?.state, 'waiting')
})

test('nothing to show without a list at rest, and unreadable answers are no plan', () => {
  assert.equal(workView(null, undefined), null)
  assert.equal(workView(readWorkPlan({ plan: { running: false, steps: [] } }), undefined), null)
  for (const value of [
    null,
    {},
    { plan: null },
    { plan: { steps: 'x' } },
    { plan: { running: true, steps: [{ content: 'a', status: 'whatever' }] } },
  ])
    assert.equal(readWorkPlan(value), null)
})

test('a step that carries a secret is masked before it is shown', () => {
  const key = `sk-${'a1B2c3D4e5'.repeat(8)}`
  const plan = readWorkPlan({ plan: { steps: [{ content: `Use ${key}`, status: 'pending' }] } })

  assert.doesNotMatch(JSON.stringify(plan), new RegExp(key))
})

test('the live line names the call in plain words and points to it, never a raw tool name', () => {
  const tools = (tool: Record<string, unknown>) =>
    active({ tools: [{ id: 'c1', status: 'running', ...tool }] })

  assert.deepEqual(liveLine(tools({ title: 'Read src/a.ts', kind: 'read' })), {
    text: 'Reading a file',
    callId: 'c1',
  })
  assert.deepEqual(
    liveLine(
      tools({ title: 'x', terminal: { terminalId: 't', command: 'pnpm test', status: 'running' } }),
    ),
    { text: 'Running a command', command: 'pnpm test', callId: 'c1' },
  )
  assert.doesNotMatch(liveLine(tools({ title: 'mcp__acme__do_it' })).text, /mcp__/)
  assert.deepEqual(liveLine(active()), { text: 'Thinking…' })
})

test('only a finished step keeps the check the server gave it, and only in its own shape', () => {
  const at = Date.UTC(2026, 11, 21)
  const plan = readWorkPlan({
    plan: {
      steps: [
        { content: 'a', status: 'completed', checked: { kind: 'command', callId: 'c', at } },
        { content: 'b', status: 'pending', checked: { kind: 'command', callId: 'c', at } },
        { content: 'c', status: 'completed', checked: true },
        { content: 'd', status: 'completed' },
      ],
    },
  })

  assert.deepEqual(
    plan?.items.map((item) => item.checked),
    [{ kind: 'command', at }, undefined, undefined, undefined],
  )
})

test("a check written in a message's own list is the agent's claim and is dropped", () => {
  const items = normalizePlan({
    todos: [{ content: 'a', status: 'completed', checked: { kind: 'command', at: 1 } }],
  })

  assert.deepEqual(items, [{ text: 'a', status: 'completed' }])
})
