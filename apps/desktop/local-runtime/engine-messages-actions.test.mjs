import assert from 'node:assert/strict'
import { test } from 'node:test'

import { anthropicActions } from './mexerica/engine/anthropic-actions.mjs'

test('a compatible Messages service can reuse an index and ID after closing a block', () => {
  const pending = []
  const observe = anthropicActions(
    () => assert.fail('a complete action was rejected'),
    (open) => pending.push(open),
  )

  for (let count = 0; count < 2; count++) {
    observe({
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', name: 'channel_read', id: 'toolu_fixture', input: {} },
    })
    observe({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'input_json_delta', partial_json: '{"channelId":"fixture"}' },
    })
    observe({ type: 'content_block_stop', index: 0 })
  }
  observe({ type: 'message_delta', delta: { stop_reason: 'end_turn' } })
  observe({ type: 'message_stop' })
  assert.deepEqual(pending, [true, true, false])
})
