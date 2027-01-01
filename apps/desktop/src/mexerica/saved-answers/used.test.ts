import assert from 'node:assert/strict'
import { test } from 'node:test'

import { segmentParts, foldedTurnLayout } from '../../components/agent/panel/toolRuns.ts'
import { isAlwaysVisiblePart } from '../activity-detail/filter.ts'

import { readUsedSavedAnswer } from './used.ts'

import type { Part } from '../../components/agent/panel/parts.ts'

const savedAnswer = {
  id: 'a1',
  question: 'Which size?',
  options: [],
  multiSelect: false,
  answer: { text: 'Ask' },
  scope: 'team',
  keptBy: { userId: 'u1' },
  version: 1,
  createdAt: '2026-12-28T12:00:00.000Z',
  updatedAt: '2026-12-28T12:00:00.000Z',
}
const payload = { status: 'used_saved_answer', savedAnswer }
const blocks = [{ type: 'text', text: JSON.stringify(payload) }]

test('both output shapes read the same, under any server prefix', () => {
  for (const name of ['use_saved_answer', 'mcp__preview__use_saved_answer'])
    for (const output of [
      payload,
      blocks,
      JSON.stringify(payload),
      { content: blocks },
      { metadata: { truncated: false }, output: JSON.stringify(payload, null, 2) },
    ])
      assert.equal(readUsedSavedAnswer(name, output)?.id, 'a1')
})

test('anything else reads as nothing', () => {
  const strange = [
    undefined,
    'done',
    [],
    [...blocks, ...blocks],
    [{ type: 'image', text: JSON.stringify(payload) }],
    { savedAnswer },
    { ...payload, savedAnswer: { ...savedAnswer, scope: 'world' } },
    { ...payload, savedAnswer: { ...savedAnswer, answer: {} } },
    { ...payload, savedAnswer: { ...savedAnswer, keptBy: 'someone' } },
  ]

  for (const output of strange) assert.equal(readUsedSavedAnswer('use_saved_answer', output), null)
  assert.equal(readUsedSavedAnswer('other_tool', payload), null)
})

test('the line stays out of runs and folded work; an unreadable one does not', () => {
  const part = (output: unknown): Part => ({
    type: 'tool',
    toolCallId: 'used',
    toolName: 'use_saved_answer',
    input: {},
    state: 'output-available',
    output,
  })

  assert.deepEqual(segmentParts([part(blocks)], 0, 1), [{ kind: 'part', index: 0 }])
  assert.deepEqual(foldedTurnLayout([part(blocks)], 0, 1).planIndices, [0])
  assert.equal(isAlwaysVisiblePart(part(blocks)), true)
  assert.deepEqual(segmentParts([part('no')], 0, 1), [{ kind: 'toolRun', indices: [0] }])
})
