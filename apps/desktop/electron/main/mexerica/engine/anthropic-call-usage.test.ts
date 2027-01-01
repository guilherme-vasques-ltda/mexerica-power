import assert from 'node:assert/strict'
import { test } from 'node:test'

import { anthropicCallUsage } from './anthropic-call-usage.ts'

test('a response that names no model is still reported as a call, without one', () => {
  const calls: Record<string, unknown>[] = []
  const usage = anthropicCallUsage({}, (call) => calls.push(call), 1, new AbortController().signal)

  usage.observe({ type: 'message', stop_reason: 'end_turn', usage: { input_tokens: 3 } })
  usage.finish(false)

  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.outcome, 'completed')
  assert.equal('modelId' in calls[0]!, false)
})
