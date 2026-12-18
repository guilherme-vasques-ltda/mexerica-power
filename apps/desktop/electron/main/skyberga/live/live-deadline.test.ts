// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { duplexInstructions, DUPLEX_TOOL_DEADLINE_MS, guardedTool } from './live-deadline.ts'
import type { ToolCall } from './live-transport.ts'

const call: ToolCall = { id: 'c1', tool: 'show', input: { role: 'AXButton', label: 'Save' } }

test('a tool answers with what really happened: done or failed', async () => {
  assert.deepEqual(
    await guardedTool(
      async () => true,
      () => 0,
    )(call),
    { ok: true, status: 'done' },
  )
  assert.deepEqual(
    await guardedTool(
      async () => false,
      () => 0,
    )(call),
    {
      ok: false,
      status: 'failed',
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
  let finish: (ok: boolean) => void = () => {}
  const answer = guardedTool(
    () =>
      new Promise<boolean>((resolve) => {
        finish = resolve
      }),
    () => 0,
    20,
  )

  assert.deepEqual(await answer(call), { ok: false, status: 'timed_out' })
  finish(true)
  assert.ok(DUPLEX_TOOL_DEADLINE_MS >= 15_000 && DUPLEX_TOOL_DEADLINE_MS <= 20_000)
})

test('a result that lands after an interruption is cancelled, never done', async () => {
  let epoch = 0
  let finish: (ok: boolean) => void = () => {}
  const pending = guardedTool(
    () =>
      new Promise<boolean>((resolve) => {
        finish = resolve
      }),
    () => epoch,
  )(call)

  epoch++
  finish(true)
  assert.deepEqual(await pending, { ok: false, status: 'cancelled' })
})

test('the model is told never to claim a result before ok: true', () => {
  assert.match(duplexInstructions, /function_result/)
  assert.match(duplexInstructions, /ok: true/)
  assert.match(duplexInstructions, /never click or type/)
})
