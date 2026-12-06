import { describe, expect, test } from 'bun:test'

import { cardFromFrames } from './chat'

const frame = (event: Record<string, unknown>) => `data: ${JSON.stringify(event)}\n\n`
const INPUT = frame({
  type: 'tool-input-available',
  toolCallId: 'call-1',
  toolName: 'read',
  input: { file_path: 'a.ts' },
})
const ASK = frame({
  type: 'tool-approval-request',
  toolCallId: 'call-1',
  approvalId: 'openab:wait-1',
})
const WAIT = { waitId: 'wait-1', ref: 'call-1' }

describe('the card read from the turn frames', () => {
  test('the tool and input of the call whose approval names the wait', () => {
    expect(cardFromFrames([INPUT, ASK], WAIT)).toEqual({
      waitId: 'wait-1',
      toolCallId: 'call-1',
      approvalId: 'openab:wait-1',
      toolName: 'read',
      input: { file_path: 'a.ts' },
    })
  })

  test('no input, an approval for another wait or another call: nothing is known', () => {
    expect(cardFromFrames([ASK], WAIT)).toBeNull()
    expect(cardFromFrames([INPUT], WAIT)).toBeNull()
    expect(cardFromFrames([INPUT, ASK], { waitId: 'wait-2', ref: 'call-1' })).toBeNull()
    expect(cardFromFrames([INPUT, ASK], { waitId: 'wait-1', ref: 'call-2' })).toBeNull()
    expect(cardFromFrames([INPUT, ASK], { waitId: 'wait-1' })).toBeNull()
    expect(
      cardFromFrames(
        [frame({ type: 'tool-input-available', toolCallId: 'call-1', toolName: 'read' }), ASK],
        WAIT,
      ),
    ).toBeNull()
  })

  test('the latest input of the call is the one shown', () => {
    const later = frame({
      type: 'tool-input-available',
      toolCallId: 'call-1',
      toolName: 'read',
      input: { file_path: 'b.ts' },
    })

    expect(cardFromFrames([INPUT, later, ASK], WAIT)?.input).toEqual({ file_path: 'b.ts' })
  })
})
