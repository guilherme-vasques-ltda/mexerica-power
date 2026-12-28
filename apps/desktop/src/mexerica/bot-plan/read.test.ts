import assert from 'node:assert/strict'
import { test } from 'node:test'

import { endedTurnPlan, liveTurnPlan, messagePlan } from './read.ts'

import type { Message } from '../../components/agent/panel/model.ts'
import type { Part, ToolPart } from '../../components/agent/panel/parts.ts'

const list = (
  texts: [string, string][],
  extra: Partial<ToolPart> = {},
  toolName = 'TodoWrite',
): ToolPart => ({
  type: 'tool',
  toolCallId: `call-${String(Math.random())}`,
  toolName,
  state: 'output-available',
  input: { todos: texts.map(([content, status]) => ({ content, status, activeForm: content })) },
  ...extra,
})

const assistant = (id: string, ...parts: Part[]): Message => ({ id, role: 'assistant', parts })
const person = (id: string): Message => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text: 'oi' }],
})
const text = (value: string): Part => ({ type: 'text', text: value })

test('the last well-formed list of a message is its plan', () => {
  const message = assistant(
    'a1',
    list([['Um', 'pending']]),
    text('feito'),
    list([
      ['Um', 'completed'],
      ['Dois', 'in_progress'],
    ]),
  )

  assert.deepEqual(messagePlan(message)?.items, [
    { text: 'Um', status: 'completed' },
    { text: 'Dois', status: 'in_progress' },
  ])
})

test('the runtimes list tools are found by name however the runtime titled them', () => {
  for (const name of [
    'TodoWrite',
    'todo_write',
    'update_plan',
    'Update TODOs',
    'write_todos',
    'todo_list',
  ])
    assert.notEqual(messagePlan(assistant('a', list([['Um', 'pending']], {}, name))), null, name)
})

test('a call that is not a list tool is not a plan, even with a list shape', () => {
  for (const name of [
    'mcp__outro__update_plan',
    'WebSearch',
    'todos',
    'TodoWriteHistory',
    'plan_update',
    'plan_create',
  ])
    assert.equal(messagePlan(assistant('a', list([['Um', 'pending']], {}, name))), null, name)
})

test('a helper call, a failed call and one still being written are not the bot plan', () => {
  const one: [string, string][] = [['Um', 'pending']]

  assert.equal(messagePlan(assistant('a', list(one, { subagent: true }))), null)
  assert.equal(messagePlan(assistant('a', list(one, { parentToolUseId: 'task-1' }))), null)
  assert.equal(messagePlan(assistant('a', list(one, { state: 'output-error' }))), null)
  assert.equal(
    messagePlan(assistant('a', list(one, { state: 'input-streaming', input: {} }))),
    null,
  )
})

test('a malformed later list does not replace a good earlier one, and an emptied list clears it', () => {
  const bad = list([['Um', 'pending']], { input: { todos: [{ content: 'x', status: '??' }] } })
  const cleared = list([], {})

  assert.deepEqual(messagePlan(assistant('a', list([['Um', 'pending']]), bad))?.items, [
    { text: 'Um', status: 'pending' },
  ])
  assert.deepEqual(messagePlan(assistant('a', list([['Um', 'pending']]), cleared))?.items, [])
})

test('the live plan is the running turn, and nothing before the bot answers', () => {
  const messages = [person('u1'), assistant('a1', list([['Velho', 'completed']])), person('u2')]

  assert.equal(liveTurnPlan(messages), null)
  assert.equal(liveTurnPlan([]), null)
  assert.deepEqual(
    liveTurnPlan([...messages, assistant('a2', list([['Novo', 'in_progress']]))])?.items,
    [{ text: 'Novo', status: 'in_progress' }],
  )
})

test('a turn that spans several messages uses its latest list', () => {
  const messages = [
    person('u1'),
    assistant('a1', list([['Um', 'pending']])),
    assistant('a2', text('pensando')),
    assistant('a3', list([['Um', 'completed']])),
  ]

  assert.deepEqual(liveTurnPlan(messages)?.items, [{ text: 'Um', status: 'completed' }])
})

test('a finished turn shows its plan once, on its last message only', () => {
  const messages = [
    person('u1'),
    assistant('a1', list([['Um', 'completed']])),
    assistant('a2', text('pronto')),
    person('u2'),
    assistant('a3', text('sem plano')),
  ]

  assert.equal(endedTurnPlan(messages, 'a1'), null)
  assert.deepEqual(endedTurnPlan(messages, 'a2')?.items, [{ text: 'Um', status: 'completed' }])
  assert.equal(endedTurnPlan(messages, 'a3'), null)
  assert.equal(endedTurnPlan(messages, 'u1'), null)
  assert.equal(endedTurnPlan(messages, 'missing'), null)
})

test('a list the bot cleared in a later message does not bring the earlier one back', () => {
  const messages = [
    person('u1'),
    assistant('a1', list([['Um', 'pending']])),
    assistant('a2', list([], {})),
  ]

  assert.equal(liveTurnPlan(messages), null)
  assert.equal(endedTurnPlan(messages, 'a2'), null)
})

test('an automatic continuation is its own turn, live and ended', () => {
  const messages = [
    person('u1'),
    assistant('a1', list([['Velho', 'completed']])),
    { ...assistant('a2', text('retomei')), turnOrigin: 'autonomous' as const },
  ]

  assert.equal(liveTurnPlan(messages), null)
  assert.deepEqual(endedTurnPlan(messages, 'a1')?.items, [{ text: 'Velho', status: 'completed' }])
  assert.equal(endedTurnPlan(messages, 'a2'), null)
  const next = [
    ...messages.slice(0, 2),
    {
      ...assistant('a2', list([['Novo', 'in_progress']])),
      turnOrigin: 'autonomous' as const,
    },
  ]

  assert.deepEqual(liveTurnPlan(next)?.items, [{ text: 'Novo', status: 'in_progress' }])
})

test('an older reported list at its cap is partial and a new complete list is explicit', () => {
  const steps: [string, string][] = Array.from({ length: 50 }, (_, i) => [
    `Step ${i + 1}`,
    'completed',
  ])
  const old = list(steps, { toolCallId: 'acp-plan-old' })
  const complete = { ...old, input: { ...(old.input as object), partial: false } }

  assert.equal(messagePlan(assistant('a', old))?.partial, true)
  assert.equal(messagePlan(assistant('a', complete))?.partial, undefined)
  assert.equal(messagePlan(assistant('a', list(steps)))?.partial, undefined)
})
