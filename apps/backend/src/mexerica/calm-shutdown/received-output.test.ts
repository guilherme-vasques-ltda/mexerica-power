import { expect, test } from 'bun:test'

import { newOutput, outputIncomplete, receivedMeta } from './received-output'

const piece = (
  sessionId: string,
  output?: Record<string, unknown>,
  update?: Record<string, unknown>,
) => ({
  sessionId,
  ...(update ? { update } : {}),
  ...(output ? { _meta: { 'ai.mexerica/output': output } } : {}),
})

test('a piece that already arrived is not heard twice, whichever line brings it', () => {
  expect(newOutput(piece('once', { run: 'a', n: 1 }))).toBe(true)
  expect(newOutput(piece('once', { run: 'a', n: 2 }))).toBe(true)
  expect(newOutput(piece('once', { run: 'a', n: 2 }))).toBe(false)
  expect(newOutput(piece('once', { run: 'a', n: 1 }))).toBe(false)
  expect(receivedMeta('once')).toEqual({ 'ai.mexerica/outputReceived': { run: 'a', n: 2 } })
})

test('a restarted computer counts from one again and is heard', () => {
  newOutput(piece('restart', { run: 'a', n: 9 }))
  expect(newOutput(piece('restart', { run: 'b', n: 1 }))).toBe(true)
  expect(receivedMeta('restart')).toEqual({ 'ai.mexerica/outputReceived': { run: 'b', n: 1 } })
})

test('an older app sends no number: everything passes and nothing is said to have arrived', () => {
  expect(newOutput(piece('old'))).toBe(true)
  expect(newOutput(piece('old'))).toBe(true)
  expect(receivedMeta('old')).toEqual({ 'ai.mexerica/outputReceived': {} })
})

test('a hole in the answer is told once', () => {
  newOutput(piece('hole', { run: 'a', n: 5, gap: true }))
  expect(outputIncomplete('hole')).toBe(true)
  expect(outputIncomplete('hole')).toBe(false)
})

test('the place before each turn is told once, so a server that dies leaves it to the next one', () => {
  const told: number[] = []
  const hear = (n: number, state?: string) =>
    newOutput(
      piece(
        'turns',
        { run: 'a', n },
        state ? { sessionUpdate: 'runtime_state', snapshot: { state } } : undefined,
      ),
      (_session, before) => told.push(before.n),
    )

  hear(5, 'active')
  hear(6)
  hear(7, 'idle')
  expect(told).toEqual([4])
  hear(7, 'idle')
  hear(8, 'active')
  hear(9)
  expect(told).toEqual([4, 7])
})

test('hearing that a turn ended on another server does not count its words as received', () => {
  const hear = (n: number, state?: string) =>
    newOutput(
      piece(
        'elsewhere',
        { run: 'a', n },
        state ? { sessionUpdate: 'runtime_state', snapshot: { state } } : undefined,
      ),
    )

  expect(hear(1, 'idle')).toBe(true)
  expect(hear(2, 'active')).toBe(true)
  expect(hear(5, 'idle')).toBe(true)
  // That server died, and this one asks for the rest.
  expect([hear(3), hear(4), hear(5, 'idle')]).toEqual([true, true, true])
  expect(hear(4)).toBe(false)
})
