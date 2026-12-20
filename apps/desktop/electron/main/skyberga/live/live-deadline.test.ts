// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { duplexInstructions, DUPLEX_TOOL_DEADLINE_MS, guardedTool } from './live-deadline.ts'
import type { ToolCall, ToolOutcome } from './live-transport.ts'

const call: ToolCall = { id: 'c1', tool: 'show', input: { role: 'AXButton', label: 'Save' } }

test('a tool answers with what really happened: done or failed', async () => {
  assert.deepEqual(
    await guardedTool(
      async () => ({ ok: true }),
      () => 0,
    )(call),
    { ok: true, status: 'done' },
  )
  assert.deepEqual(
    await guardedTool(
      async () => ({ ok: false, reason: 'protected_app' }),
      () => 0,
    )(call),
    {
      ok: false,
      status: 'failed',
      reason: 'protected_app',
    },
  )
  assert.deepEqual(
    await guardedTool(
      () => Promise.reject(new Error('x')),
      () => 0,
    )(call),
    { ok: false, status: 'failed' },
  )
})

test('a tool with no answer by the deadline is said to have timed out, and a late result is dropped', async () => {
  let finish: (outcome: ToolOutcome) => void = () => {}
  const answer = guardedTool(
    () =>
      new Promise<ToolOutcome>((resolve) => {
        finish = resolve
      }),
    () => 0,
    20,
  )

  assert.deepEqual(await answer(call), { ok: false, status: 'timed_out' })
  finish({ ok: true })
  assert.ok(DUPLEX_TOOL_DEADLINE_MS >= 15_000 && DUPLEX_TOOL_DEADLINE_MS <= 20_000)
})

test('a result that lands after an interruption is cancelled, never done', async () => {
  let epoch = 0
  let finish: (outcome: ToolOutcome) => void = () => {}
  const pending = guardedTool(
    () =>
      new Promise<ToolOutcome>((resolve) => {
        finish = resolve
      }),
    () => epoch,
  )(call)

  epoch++
  finish({ ok: true })
  assert.deepEqual(await pending, { ok: false, status: 'cancelled' })
})

test('the model is told never to claim a result before ok: true', () => {
  assert.match(duplexInstructions, /function_result/)
  assert.match(duplexInstructions, /ok: true/)
  assert.match(duplexInstructions, /never click or type/)
})
