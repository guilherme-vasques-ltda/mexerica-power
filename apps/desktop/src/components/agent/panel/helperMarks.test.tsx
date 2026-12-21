import assert from 'node:assert/strict'
import { test } from 'bun:test'

import { applyEvent } from './applyEvent'
import { normalizePersistedPart } from './persistence'

import type { ToolPart } from './parts'

const call = (extra: Record<string, unknown>) =>
  applyEvent([], {
    type: 'tool-input-available',
    toolCallId: 'c1',
    toolName: 'TodoWrite',
    input: { todos: [] },
    ...extra,
  })[0] as ToolPart

test('a live call keeps the marks that say a helper made it', () => {
  assert.equal(call({ parentToolUseId: 'task-1' }).parentToolUseId, 'task-1')
  assert.equal(call({ subagent: true }).subagent, true)
})

test('a call the Bot made carries no helper mark', () => {
  const part = call({ parentToolUseId: '', subagent: 'yes' })

  assert.equal('parentToolUseId' in part, false)
  assert.equal('subagent' in part, false)
})

test('a stored call keeps its helper marks in both stored shapes', () => {
  const stored = {
    toolCallId: 'c1',
    state: 'output-available',
    parentToolUseId: 'task-1',
    subagent: true,
  }

  for (const shape of [
    { type: 'tool', toolName: 'TodoWrite', ...stored },
    { type: 'tool-TodoWrite', ...stored },
  ]) {
    const part = normalizePersistedPart(shape) as ToolPart

    assert.equal(part.parentToolUseId, 'task-1')
    assert.equal(part.subagent, true)
  }
  assert.equal(
    'subagent' in
      (normalizePersistedPart({
        type: 'tool',
        toolName: 'Read',
        toolCallId: 'c',
        state: 'input-available',
      }) as ToolPart),
    false,
  )
})

test('a call whose result frame says a helper made it is marked from then on', () => {
  const parts = applyEvent([call({})], {
    type: 'tool-output-available',
    toolCallId: 'c1',
    output: 'ok',
    parentToolUseId: 'task-9',
  })

  assert.equal((parts[0] as ToolPart).parentToolUseId, 'task-9')
})
