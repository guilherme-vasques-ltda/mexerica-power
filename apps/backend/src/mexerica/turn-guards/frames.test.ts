import { describe, expect, test } from 'bun:test'

import { TURN_GUARD_FRAME, createTurnRepeatGuard, turnQuietFrame } from './frames'

describe('turn guard frames', () => {
  test('the repeat guard emits one frame at the third identical call', () => {
    const frames: Record<string, unknown>[] = []
    const guard = createTurnRepeatGuard((frame) => frames.push(frame))

    for (const id of ['a', 'b', 'c', 'd'])
      guard.tool({ toolCallId: id, title: 'Bash', rawInput: { command: 'npm test' } })

    expect(frames).toEqual([{ type: TURN_GUARD_FRAME, guard: 'repeat', toolCallId: 'c', count: 3 }])
  })

  test('clearing the guard at the end of the turn forgets earlier calls', () => {
    const frames: Record<string, unknown>[] = []
    const guard = createTurnRepeatGuard((frame) => frames.push(frame))

    guard.tool({ toolCallId: 'a', title: 'Bash', rawInput: { command: 'x' } })
    guard.tool({ toolCallId: 'b', title: 'Bash', rawInput: { command: 'x' } })
    guard.clear()
    guard.tool({ toolCallId: 'c', title: 'Bash', rawInput: { command: 'x' } })
    expect(frames).toEqual([])
  })

  test('the quiet frame carries the state and since when the tool went quiet', () => {
    expect(turnQuietFrame({ quiet: true, since: 42 })).toEqual({
      type: 'atlas-turn-guard',
      guard: 'quiet',
      quiet: true,
      since: 42,
    })
  })
})
