import { describe, expect, test } from 'bun:test'

import {
  MAX_REPEAT_SIGNATURES,
  callSignature,
  createRepeatDetector,
  stableJson,
} from './repeat-detector'

const call = (toolCallId: string, rawInput: unknown, title = 'Bash') => ({
  toolCallId,
  title,
  rawInput,
})

describe('stableJson', () => {
  test('orders object keys at every depth', () => {
    expect(stableJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: 3 } })).toBe(
      stableJson({ a: { c: 3, d: [2, { y: 2, z: 1 }] }, b: 1 }),
    )
  })

  test('keeps array order meaningful', () => {
    expect(stableJson([1, 2])).not.toBe(stableJson([2, 1]))
  })
})

describe('callSignature', () => {
  test('is the tool name and a 16-hex digest of the arguments', () => {
    expect(callSignature('Bash', { command: 'ls' })).toMatch(/^Bash:[0-9a-f]{16}$/)
  })

  test.each([
    [undefined],
    [null],
    [{}],
    [[]],
    [''],
    ['   '],
    [{ command: '' }],
    [{ command: '  ' }],
  ])('ignores a call without real arguments (%p)', (args: unknown) => {
    expect(callSignature('Bash', args)).toBeNull()
  })
})

describe('createRepeatDetector', () => {
  test('three identical calls warn exactly once, at the third, even with keys reordered', () => {
    const detector = createRepeatDetector()
    const warnings = [
      detector.observe(call('a', { command: 'npm test', cwd: '/w' })),
      detector.observe(call('b', { cwd: '/w', command: 'npm test' })),
      detector.observe(call('c', { command: 'npm test', cwd: '/w' })),
      detector.observe(call('d', { command: 'npm test', cwd: '/w' })),
    ]

    expect(warnings).toEqual([null, null, { toolCallId: 'c', count: 3 }, null])
  })

  test('warns again at six and never in between or after', () => {
    const detector = createRepeatDetector()
    const counts = Array.from({ length: 8 }, (_, i) =>
      detector.observe(call(String(i), { command: 'x' })),
    ).map((warning) => warning?.count ?? null)

    expect(counts).toEqual([null, null, 3, null, null, 6, null, null])
  })

  test('calls with different arguments or tools never warn', () => {
    const detector = createRepeatDetector()
    const warnings = [
      detector.observe(call('a', { command: 'ls' })),
      detector.observe(call('b', { command: 'ls -la' })),
      detector.observe(call('c', { command: 'pwd' })),
      detector.observe(call('d', { command: 'ls' }, 'Read')),
      detector.observe(call('e', { command: 'ls' }, 'Grep')),
    ]

    expect(warnings.every((warning) => warning === null)).toBe(true)
  })

  test('partial updates of one tool call are not new executions', () => {
    const detector = createRepeatDetector()
    const warnings = [
      detector.observe(call('a', undefined)),
      detector.observe(call('a', { command: 'ls' })),
      detector.observe(call('a', { command: 'ls' })),
      detector.observe({ ...call('a', { command: 'ls' }), status: 'completed' }),
      detector.observe(call('a', { command: 'ls' })),
    ]

    expect(warnings.every((warning) => warning === null)).toBe(true)
    expect(detector.observe(call('b', { command: 'ls' }))).toBeNull()
    expect(detector.observe(call('c', { command: 'ls' }))).toEqual({ toolCallId: 'c', count: 3 })
  })

  test('bare calls without arguments are ignored', () => {
    const detector = createRepeatDetector()

    for (const id of ['a', 'b', 'c', 'd']) expect(detector.observe(call(id, {}))).toBeNull()
    expect(detector.size()).toBe(0)
  })

  test('holds at most 256 signatures and evicts the least recently used', () => {
    const detector = createRepeatDetector()
    let id = 0
    const fill = (count: number) => {
      for (let i = 0; i < count; i++) {
        detector.observe(call(`f${String(id)}`, { n: id }))
        id++
        expect(detector.size()).toBeLessThanOrEqual(MAX_REPEAT_SIGNATURES)
      }
    }

    expect(MAX_REPEAT_SIGNATURES).toBe(256)
    detector.observe(call('old-1', { stale: true }))
    detector.observe(call('old-2', { stale: true }))
    detector.observe(call('recent-1', { fresh: true }))
    fill(200)
    detector.observe(call('recent-2', { fresh: true }))
    fill(100)
    expect(detector.size()).toBe(MAX_REPEAT_SIGNATURES)
    expect(detector.observe(call('old-3', { stale: true }))).toBeNull()
    expect(detector.observe(call('recent-3', { fresh: true }))).toEqual({
      toolCallId: 'recent-3',
      count: 3,
    })
  })

  test('clear drops every signature, so the next turn starts from zero', () => {
    const detector = createRepeatDetector()

    detector.observe(call('a', { command: 'x' }))
    detector.observe(call('b', { command: 'x' }))
    detector.clear()
    expect(detector.size()).toBe(0)
    expect(detector.observe(call('c', { command: 'x' }))).toBeNull()
    expect(detector.observe(call('d', { command: 'x' }))).toBeNull()
    expect(detector.observe(call('e', { command: 'x' }))).toEqual({ toolCallId: 'e', count: 3 })
  })
})
