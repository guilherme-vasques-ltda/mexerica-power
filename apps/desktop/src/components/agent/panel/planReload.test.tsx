import assert from 'node:assert/strict'
import { test } from 'bun:test'

import { endedTurnPlan, liveTurnPlan } from '../../../mexerica/bot-plan/read'

import { applyEvent } from './applyEvent'
import { fromPersistedMessages } from './persistence'
import { toPersistedMessages } from './toUiMessages'

import type { Message } from './model'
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

test('the list a turn carried is the same before and after the conversation is reloaded', () => {
  const live: Message[] = [
    person,
    { id: 'a1', role: 'assistant', parts: [...list, { type: 'text', text: 'Pronto.' }] },
  ]
  const after = reloaded(live)
  const expected = [
    { text: 'Ler o contrato', status: 'completed' },
    { text: 'Escrever o resumo', status: 'in_progress' },
  ]

  assert.deepEqual(endedTurnPlan(live, 'a1'), expected)
  assert.deepEqual(endedTurnPlan(after, 'a1'), expected)
  assert.deepEqual(liveTurnPlan(after), expected)
})

test('a list written by a helper stays out of the Bot checklist after a reload too', () => {
  const helper = frames('c2', todos(['Passo do ajudante', 'pending']), {
    parentToolUseId: 'task-1',
  })
  const after = reloaded([person, { id: 'a1', role: 'assistant', parts: helper }])

  assert.equal(liveTurnPlan(after), null)
  assert.equal(endedTurnPlan(after, 'a1'), null)
})

test('an automatic continuation after a reload does not take the earlier turn list', () => {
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
  assert.equal(endedTurnPlan(after, 'a1')?.length, 2)
})
