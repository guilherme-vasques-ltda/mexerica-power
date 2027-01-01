import assert from 'node:assert/strict'
import { test } from 'node:test'

import { executionLine } from './executionLine.ts'

const asked = {
  at: '2026-12-01T00:00:00Z',
  agentChosen: false,
  runtimeLabel: 'Codex in Studio',
  model: { value: 'opus', source: 'inherited' as const, applied: true },
}
const turn = {
  at: '2026-12-01T00:01:00Z',
  ended: 'normal' as const,
  runtimeLabel: 'Codex',
  modelSource: 'responded' as const,
}

test('an older server sends nothing, so the row is as before', () => {
  assert.equal(executionLine(undefined, 'Codex'), undefined)
})

test('asked, confirmed and not reported are told apart in words', () => {
  assert.equal(executionLine({ asked }, undefined), 'Asked: opus · Codex in Studio')
  assert.equal(
    executionLine({ asked, lastTurn: { ...turn, models: null } }, undefined),
    'Model not reported · Codex',
  )
  assert.equal(
    executionLine({ asked, lastTurn: { ...turn, models: ['claude-opus-5-5', 'b'] } }, undefined),
    'Confirmed: claude-opus-5-5 +1 · Codex',
  )
})

test('only a model that answered is called confirmed', () => {
  const lineOf = (modelSource: 'responded' | 'configured' | undefined) =>
    executionLine({ lastTurn: { ...turn, modelSource, models: ['m-1'] } }, undefined)

  assert.equal(lineOf('responded'), 'Confirmed: m-1 · Codex')
  assert.equal(lineOf('configured'), 'Configured: m-1 · Codex')
  assert.equal(lineOf(undefined), 'Configured: m-1 · Codex')
})

test('a different model is said first, so a narrow row still shows it', () => {
  const line = executionLine(
    { asked, lastTurn: { ...turn, models: ['claude-sonnet-5-5'], comparison: 'different' } },
    undefined,
  )

  assert.equal(line, 'Differs from asked · Confirmed: claude-sonnet-5-5 · Codex')
})

test('with no model asked, the computer is not read as one', () => {
  const nothing = { at: asked.at, agentChosen: false, runtimeLabel: 'Codex' }

  assert.equal(executionLine({ asked: nothing }, undefined), 'Model not reported · Codex')
})
