import assert from 'node:assert/strict'
import { test } from 'bun:test'

import { endedTurnPlan, liveTurnPlan } from '../../../mexerica/bot-plan/read'

import { applyEvent } from './applyEvent'
import { fromPersistedMessages } from './persistence'
import { toPersistedMessages } from './toUiMessages'

import type { Message } from './model'
import type { ToolPart } from './parts'
import type { AgentPersistedMessage } from '../../../api'

const todos = (...rows: [string, string][]) => ({
  todos: rows.map(([content, status]) => ({ content, status, activeForm: content })),
})

const frames = (toolCallId: string, input: unknown, extra: Record<string, unknown> = {}) =>
  [
    { type: 'tool-input-available', toolCallId, toolName: 'Update TODOs', input, ...extra },
    { type: 'tool-output-available', toolCallId, output: 'ok', ...extra },
  ].reduce(applyEvent, [] as ReturnType<typeof applyEvent>)

const reloaded = (messages: Message[]): Message[] =>
  fromPersistedMessages(
    JSON.parse(JSON.stringify(toPersistedMessages(messages))) as AgentPersistedMessage[],
  )

const person: Message = { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'resuma' }] }
const list = frames(
  'c1',
  todos(['Ler o contrato', 'completed'], ['Escrever o resumo', 'in_progress']),
)

test('the list a turn carried survives being stored and read back', () => {
  const live: Message[] = [
    person,
    { id: 'a1', role: 'assistant', parts: [...list, { type: 'text', text: 'Pronto.' }] },
  ]
  const after = reloaded(live)
  const expected = [
    { text: 'Ler o contrato', status: 'completed' },
    { text: 'Escrever o resumo', status: 'in_progress' },
  ]

  assert.deepEqual(endedTurnPlan(live, 'a1')?.items, expected)
  assert.deepEqual(endedTurnPlan(after, 'a1')?.items, expected)
  assert.deepEqual(liveTurnPlan(after)?.items, expected)
})

test('a list written by a helper keeps its mark when stored and read back, and stays out of the Bot checklist', () => {
  const helper = frames('c2', todos(['Passo do ajudante', 'pending']), {
    parentToolUseId: 'task-1',
  })
  const after = reloaded([person, { id: 'a1', role: 'assistant', parts: helper }])

  const [call] = after[1].parts as ToolPart[]

  assert.equal(call.type, 'tool')
  assert.equal(call.parentToolUseId, 'task-1')
  assert.equal(liveTurnPlan(after), null)
  assert.equal(endedTurnPlan(after, 'a1'), null)
})

test('an automatic continuation, once stored and read back, does not take the earlier turn list', () => {
  const after = reloaded([
    person,
    { id: 'a1', role: 'assistant', parts: list },
    {
      id: 'a2',
      role: 'assistant',
      parts: [{ type: 'text', text: 'retomei' }],
      turnOrigin: 'autonomous',
    },
  ])

  assert.equal(liveTurnPlan(after), null)
  assert.equal(endedTurnPlan(after, 'a2'), null)
  assert.equal(endedTurnPlan(after, 'a1')?.items.length, 2)
})

const reported = (...rows: [string, string][]) =>
  [
    {
      type: 'tool-input-available',
      toolCallId: 'acp-plan',
      toolName: 'TodoWrite',
      input: { todos: rows.map(([content, status]) => ({ content, status })) },
    },
    { type: 'tool-output-available', toolCallId: 'acp-plan', output: null },
  ] as const

test('the list the server sends for an agent plan replaces itself, ends the turn and survives a reload', () => {
  const stream = [
    ...reported(['Ler o contrato', 'in_progress'], ['Escrever o resumo', 'pending']),
    ...reported(['Ler o contrato', 'completed'], ['Escrever o resumo', 'in_progress']),
  ].reduce(applyEvent, [] as ReturnType<typeof applyEvent>)
  const live: Message[] = [
    person,
    { id: 'a1', role: 'assistant', parts: [...stream, { type: 'text', text: 'Pronto.' }] },
  ]
  const expected = [
    { text: 'Ler o contrato', status: 'completed' },
    { text: 'Escrever o resumo', status: 'in_progress' },
  ]

  assert.equal(stream.filter((part) => part.type === 'tool').length, 1)
  assert.deepEqual(liveTurnPlan(live)?.items, expected)
  assert.deepEqual(endedTurnPlan(live, 'a1')?.items, expected)
  assert.deepEqual(liveTurnPlan(reloaded(live))?.items, expected)
  assert.deepEqual(endedTurnPlan(reloaded(live), 'a1')?.items, expected)
})

test('an emptied agent plan clears the list, live and after a reload', () => {
  const stream = [...reported(['Ler o contrato', 'pending']), ...reported()].reduce(
    applyEvent,
    [] as ReturnType<typeof applyEvent>,
  )
  const live: Message[] = [person, { id: 'a1', role: 'assistant', parts: stream }]

  assert.equal(liveTurnPlan(live), null)
  assert.equal(liveTurnPlan(reloaded(live)), null)
})
