import { describe, expect, test } from 'bun:test'

import { parseSseDataPayload } from './agent-stream-watchdog'

describe('parseSseDataPayload', () => {
  test('reassembles a multi-line data frame (large tool input split across lines)', () => {
    const raw = 'data: {"type":"tool-input-available",\ndata: "input":{"command":"echo hi"}}'

    expect(parseSseDataPayload(raw)).toEqual({
      type: 'tool-input-available',
      input: { command: 'echo hi' },
    })
  })

  test('ignores comment/heartbeat lines and [DONE] sentinels', () => {
    expect(parseSseDataPayload(': atlas-heartbeat')).toBeNull()
    expect(parseSseDataPayload('data: [DONE]')).toBeNull()
  })
})
