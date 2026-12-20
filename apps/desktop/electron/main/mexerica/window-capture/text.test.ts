import assert from 'node:assert/strict'
import { test } from 'node:test'

import { windowText } from './text.ts'

import type { OcrLabel } from '../skyberga/label-match.ts'

const label = (text: string, x: number, y: number, height = 16): OcrLabel => ({
  text,
  rect: { x, y, width: 60, height },
  windowId: 1,
})

test('windowText orders labels top to bottom, then left to right within a line', () => {
  const result = windowText([label('right', 120, 2), label('below', 0, 40), label('left', 0, 1)])

  assert.equal(result.text, 'left right\nbelow')
  assert.equal(result.count, 3)
})

test('windowText redacts tokens, emails and password words and drops bullet-only labels', () => {
  const result = windowText([
    label('user ana@example.com', 0, 0),
    label('token sk-abcdefghijklmnopqrstuvwx', 0, 30),
    label('Password: hunter2', 0, 60),
    label('••••••••', 0, 90),
  ])

  assert.match(result.text, /\[redacted\]/)
  assert.doesNotMatch(result.text, /ana@example\.com|sk-abcdef|hunter2|••••/)
  assert.equal(result.count, 3)
})

test('windowText caps at 200 items and 4000 characters', () => {
  const many = Array.from({ length: 260 }, (_, index) =>
    label(`item ${String(index)}`, 0, index * 20),
  )
  const capped = windowText(many)

  assert.equal(capped.count, 200)
  assert.equal(capped.text.split('\n').length, 200)
  const long = Array.from({ length: 40 }, (_, index) =>
    label(`${String(index)} `.padEnd(150, 'a'), 0, index * 20),
  )
  const chars = windowText(long)

  assert.ok(chars.text.length <= 4000)
  assert.ok(chars.text.length > 0)
})
