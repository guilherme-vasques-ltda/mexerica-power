import { describe, expect, test } from 'bun:test'

import { createPreviewAssistantPartAccumulator } from '@/lib/claude-code-preview/preview-transcript'
import { createPreviewToolLog } from '@/routes/agent/chat-preview-tool-log'

import { FAL_CARD, IMAGE_CARD, keepShownCard, REPORT_CARD } from './kept'

function turn() {
  const log = createPreviewToolLog()
  const order = createPreviewAssistantPartAccumulator()

  return { order, keep: keepShownCard(log, order), parts: () => order.materialize(log.list()) }
}

describe('keepShownCard', () => {
  test.each([
    [FAL_CARD, { mexericaFalBatch: { batchId: 'b' } }],
    [IMAGE_CARD, { mexericaImageOrder: { orderId: 'o' } }],
    [REPORT_CARD, { mexericaSupportReport: { reportId: 'r' } }],
  ])('stores %s where the turn drew it', (toolName, input) => {
    const { order, keep, parts } = turn()

    keep({ type: 'tool-input-available', toolCallId: 'card', toolName, input })
    keep({ type: 'tool-output-available', toolCallId: 'card', output: { shown: true } })
    order.appendText('Approve it on the card.')

    expect(parts()).toMatchObject([
      {
        type: `tool-${toolName}`,
        toolCallId: 'card',
        state: 'output-available',
        input,
        output: { shown: true },
      },
      { type: 'text', text: 'Approve it on the card.' },
    ])
  })

  test('leaves every other frame to the live turn alone', () => {
    const { keep, parts } = turn()

    keep({ type: 'tool-input-available', toolCallId: 'ask', toolName: 'request_user_decision' })
    keep({ type: 'tool-output-available', toolCallId: 'ask', output: {} })
    keep({ type: 'text-delta', delta: 'hi' })

    expect(parts()).toEqual([])
  })
})
