// Original clean-room tests for Mexerica (MEP-898).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { findSafeHighlightRanges, splitHighlightedSegments } from './safeHighlight.ts'

test('highlights diacritic-insensitive matches with exact original offsets', () => {
  const text = 'Relatório de Ação e entrega'
  const ranges = findSafeHighlightRanges(text, 'relatorio acao')

  assert.deepEqual(ranges, [
    { start: 0, end: 9 },
    { start: 13, end: 17 },
  ])
  const segments = splitHighlightedSegments(text, ranges)

  assert.deepEqual(segments, [
    { text: 'Relatório', highlighted: true },
    { text: ' de ', highlighted: false },
    { text: 'Ação', highlighted: true },
    { text: ' e entrega', highlighted: false },
  ])
})

test('clamps and merges backend ranges and keeps HTML literal as plain text', () => {
  const text = '<img src=x onerror=alert(1)> hello'
  const segments = splitHighlightedSegments(text, [
    { start: 0, end: 10 },
    { start: 5, end: 28 },
    { start: 99, end: 150 },
  ])

  assert.deepEqual(segments, [
    { text: '<img src=x onerror=alert(1)>', highlighted: true },
    { text: ' hello', highlighted: false },
  ])
})

test('runs in linear time on adversarial regex-like inputs', () => {
  const huge = `${'a'.repeat(50_000)} needle`
  const started = performance.now()
  const ranges = findSafeHighlightRanges(huge, '(a+)+$ needle ([0-9]+)*')

  assert.equal(ranges.length, 1)
  assert.equal(huge.slice(ranges[0]!.start, ranges[0]!.end), 'needle')
  assert.ok(performance.now() - started < 100)
})

test('matches Greek words whichever sigma they end with', () => {
  for (const [text, query] of [
    ['ΟΔΟΣ', 'ΟΔΟΣ'],
    ['οδός', 'ΟΔΟΣ'],
    ['ΟΔΟΣ', 'οδός'],
  ] as const)
    assert.deepEqual(findSafeHighlightRanges(text, query), [{ start: 0, end: 4 }], query)
})

test('an emoji before or inside the match keeps the highlight in place', () => {
  assert.deepEqual(findSafeHighlightRanges('😀😀 hello', 'hello'), [{ start: 5, end: 10 }])
  assert.deepEqual(findSafeHighlightRanges('oi 😀 fim', '😀'), [{ start: 3, end: 5 }])
})
