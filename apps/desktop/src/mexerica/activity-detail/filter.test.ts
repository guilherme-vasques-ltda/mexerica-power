import assert from 'node:assert/strict'
import { test } from 'node:test'

import { filterPartsForDetail } from './filter.ts'

import type { Part, ToolPart } from '../../components/agent/panel/parts.ts'

let nextId = 0
const tool = (
  state: ToolPart['state'] = 'output-available',
  extra: Partial<ToolPart> = {},
): Part => ({
  type: 'tool',
  toolCallId: `call-${String(++nextId)}`,
  toolName: 'bash',
  state,
  ...extra,
})
const text = (value: string, phase?: 'commentary' | 'final_answer'): Part => ({
  type: 'text',
  text: value,
  ...(phase ? { phase } : {}),
})
const question: Part = tool('input-available', {
  toolName: 'request_user_decision',
  input: { question: 'Publish now?', options: ['Yes', 'No'] },
})
const vault: Part = tool('input-available', {
  toolName: 'request_user_decision',
  input: { category: 'credential', secretName: 'BOAT_API_KEY', question: 'Your key' },
})
const plan: Part = tool('output-available', { toolName: 'plan', output: { planId: 'p1' } })
const artifact: Part = tool('output-available', { toolName: 'render_artifact', output: {} })
const interrupted: Part = {
  type: 'turn-interrupted',
  id: 'stop',
  reason: 'error',
  message: 'The agent stopped.',
  createdAt: '2026-01-01T00:00:00.000Z',
}
const richText: Part = text('```mexerica-ui\n{"type":"callout","version":1}\n```', 'commentary')

const parts: Part[] = [
  text('Checking.', 'commentary'), // 0
  tool(), // 1 success
  tool('output-error', { errorText: 'Boom' }), // 2 real error
  tool('input-available'), // 3 in progress
  tool('approval-requested'), // 4 approval
  question, // 5 question
  vault, // 6 vault
  plan, // 7 plan
  artifact, // 8 artifact
  interrupted, // 9 interrupted
  text('Done.', 'final_answer'), // 10 final answer
  richText, // 11 rich text block
  { type: 'reasoning', text: 'Thinking' }, // 12 reasoning
]

function shown(level: Parameters<typeof filterPartsForDetail>[1], streaming = false): number[] {
  return filterPartsForDetail(parts, level, { streaming }).visible
}

test('everything shows every part and hides none', () => {
  const result = filterPartsForDetail(parts, 'everything', { streaming: false })

  assert.deepEqual(result.hidden, [])
  assert.deepEqual(
    result.visible,
    parts.map((_, index) => index),
  )
})

test('hide successful steps drops finished routine tools and thinking only', () => {
  const visible = shown('hide-successful')

  assert.ok(!visible.includes(1), 'successful tool hides')
  assert.ok(!visible.includes(12), 'thinking hides')
  for (const index of [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    assert.ok(visible.includes(index), `part ${String(index)} stays visible`)
})

test('failures, approvals, questions, vault, plans and interruptions stay visible in every mode', () => {
  for (const level of ['everything', 'hide-successful', 'hide-technical', 'zen'] as const) {
    for (const streaming of [true, false]) {
      const visible = shown(level, streaming)

      for (const index of [2, 4, 5, 6, 7, 8, 9, 11])
        assert.ok(
          visible.includes(index),
          `${level} streaming=${String(streaming)} keeps ${String(index)}`,
        )
    }
  }
})

test('hide technical steps shows only a working indicator while streaming, then the answer', () => {
  const streaming = shown('hide-technical', true)

  assert.ok(!streaming.includes(0))
  assert.ok(!streaming.includes(1))
  assert.ok(!streaming.includes(3))
  assert.ok(!streaming.includes(10))

  const done = shown('hide-technical', false)

  assert.ok(done.includes(10), 'final answer appears after streaming')
  assert.ok(done.includes(0), 'assistant prose stays')
  assert.ok(!done.includes(1))
  assert.ok(!done.includes(3))
  assert.ok(done.includes(2), 'real error stays')
  assert.ok(done.includes(9), 'interrupted turn stays')
})

test('zen keeps requests, final answers, cards, errors and memory cards; hides commentary', () => {
  const memory: Part = {
    type: 'memory-ingest',
    id: 'm1',
    sessionId: 's1',
    kind: 'ok',
    text: 'Saved a memory',
    createdAt: '2026-01-01T00:00:00.000Z',
  }
  const withMemory = [...parts, memory]
  const streaming = filterPartsForDetail(withMemory, 'zen', { streaming: true })
  const done = filterPartsForDetail(withMemory, 'zen', { streaming: false })

  assert.ok(!streaming.visible.includes(10))
  assert.ok(done.visible.includes(10))
  assert.ok(!done.visible.includes(0))
  assert.ok(!done.visible.includes(1))
  assert.ok(done.visible.includes(withMemory.length - 1))
  for (const index of [4, 5, 6, 7, 8, 9, 11]) assert.ok(done.visible.includes(index))
})

test('a failed output carries its real error in every level', () => {
  const failed = [tool('output-available', { output: { exitCode: 2 } }), text('Done.')]

  for (const level of ['hide-successful', 'hide-technical', 'zen'] as const)
    assert.ok(filterPartsForDetail(failed, level, { streaming: false }).visible.includes(0))
})

test('invisible and interrupted bookkeeping parts never create hidden steps', () => {
  const emptyText: Part = text('   ')
  const skill: Part = tool('output-available', { toolName: 'skill' })
  const result = filterPartsForDetail([emptyText, skill], 'zen', { streaming: false })

  assert.deepEqual(result.hidden, [])
})

test('zen keeps only the last answer when the runtime marks no phase', () => {
  const plain = [text('Reading the files first.'), text(''), text('All set: the page is live.')]
  const done = filterPartsForDetail(plain, 'zen', { streaming: false })
  const technical = filterPartsForDetail(plain, 'hide-technical', { streaming: false })

  assert.ok(!done.visible.includes(0))
  assert.ok(done.visible.includes(2))
  assert.ok(technical.visible.includes(0))
})

test('a step refused for another channel shows at every level', () => {
  const refused = tool('output-error', { errorText: 'refused', needsFullAccess: true })

  for (const level of ['everything', 'hide-successful', 'hide-technical', 'zen'] as const)
    assert.deepEqual(filterPartsForDetail([refused], level, { streaming: false }).visible, [0])
})
