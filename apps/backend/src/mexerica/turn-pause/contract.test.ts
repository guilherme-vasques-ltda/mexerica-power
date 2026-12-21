// MEP-1574: the other half of the app's contract test (apps/desktop/src/mexerica/turn-pause/contract.test.ts):
// the same literals, from the server's side. A change on one side breaks the test of the other.
import { describe, expect, test } from 'bun:test'

import { turnPausedFrame } from '@/mexerica/turn-guards/frames'

import { turnPauseCapabilities } from './routes'

describe('what the server announces for a paused turn', () => {
  test('is the version and the three parts, only while the flag is on', () => {
    expect(turnPauseCapabilities(true)).toEqual({
      turnPause: { version: 1, continue: true, cancel: true, reassign: true },
    })
    expect(turnPauseCapabilities(false)).toEqual({})
  })

  test('the paused frame carries ids and a tool name, nothing more', () => {
    const frame = turnPausedFrame({
      id: 'p1',
      code: 'repeat',
      count: 12,
      tool: 'Read',
      canReassign: true,
    })

    expect(frame).toEqual({
      type: 'atlas-turn-guard',
      guard: 'paused',
      pauseId: 'p1',
      code: 'repeat',
      count: 12,
      tool: 'Read',
      canReassign: true,
    })
  })
})
