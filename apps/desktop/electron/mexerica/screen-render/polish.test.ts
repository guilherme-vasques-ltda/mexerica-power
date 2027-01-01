import assert from 'node:assert/strict'
import { test } from 'node:test'

import { looseDashes, looseNumbers, roomForAccents } from './polish.ts'

import type { Line, Shape } from './layout.ts'

const line = (text: string, baseline: number, more: Partial<Line> = {}): Line => ({
  text,
  baseline,
  size: 100,
  family: 'anton',
  block: 1,
  x: 0,
  y: baseline - 118,
  width: 400,
  height: 150,
  ...more,
})
const kinds = (lines: Line[]) => roomForAccents(lines).map(({ kind }) => kind)

test('an accent that touches the line above gets a taller line', () => {
  for (const word of ['NÚMEROS', 'NÃO', 'ÉPICO', 'ÅRET'])
    assert.deepEqual(kinds([line('TECIDO', 100), line(word, 200)]), ['line-height'])
  assert.deepEqual(kinds([line('TECIDO', 100), line(' NÃO', 200, { block: 2 })]), ['padding-top'])
})

test('the room given is enough, and more under a cedilla', () => {
  const [plain] = roomForAccents([line('TECIDO', 100), line('NÃO', 200)])
  const [cedilla] = roomForAccents([line('FORÇA', 100), line('NÃO', 200)])

  assert.ok(plain && cedilla && cedilla.value > plain.value)
  assert.deepEqual(kinds([line('TECIDO', 100), line('NÃO', 100 + plain.value)]), [])
  assert.deepEqual(kinds([line('FORÇA', 100), line('NÃO', 100 + cedilla.value)]), [])
})

test('lines without accents, apart or side by side are left alone', () => {
  assert.deepEqual(kinds([line('TECIDO', 100), line('FRACO', 200)]), [])
  assert.deepEqual(kinds([line('FORÇA', 100), line('FRACO', 200)]), [])
  assert.deepEqual(kinds([line('TECIDO', 100), line('NÃO', 200, { x: 500 })]), [])
  assert.deepEqual(kinds([line('TECIDO', 100), line('NÃO', 400)]), [])
})

test('an accent past the box painted behind it gets room inside that box', () => {
  const at = (y: number) => kinds([line('VOCÊ', 200, { backdrop: { node: 3, y } })])

  assert.deepEqual(at(100), ['padding-top'])
  assert.deepEqual(at(60), [])
})

const shape = (x: number, y: number, width: number, height: number, kept = false): Shape => ({
  x,
  y,
  width,
  height,
  kept,
  node: 1,
})
const loose = (...shapes: Shape[]) => looseDashes(shapes, 1080).length

test('a short thin dash on its own is loose', () => {
  assert.equal(loose(shape(90, 90, 130, 12)), 1)
})

test('a divider, a bar, a series and a dash marked as useful stay', () => {
  assert.equal(loose(shape(90, 90, 900, 2)), 0)
  assert.equal(loose(shape(90, 90, 130, 40)), 0)
  assert.equal(loose(shape(90, 90, 900, 12), shape(90, 90, 180, 12)), 0)
  assert.equal(loose(shape(0, 9, 60, 8), shape(80, 9, 60, 8), shape(160, 9, 60, 8)), 0)
  assert.equal(loose(shape(90, 90, 130, 12, true)), 0)
})

const cell = (text: string, x: number, width: number, number = false) =>
  line(text, 200, { x, width, ...(number ? {} : { size: 40, height: 55, y: 160 }) })

test('a label nearer the next number than its own is named', () => {
  const crowded = [
    cell('7', 0, 40, true),
    cell('pelo tecido', 180, 200),
    cell('4', 400, 40, true),
    cell('pelo preço', 580, 200),
  ]

  assert.deepEqual(looseNumbers(crowded), ['7 pelo tecido 4 pelo preço'])
})

test('a number with its label beside it is fine, and one off its line is named', () => {
  assert.deepEqual(looseNumbers([cell('64', 0, 120, true), cell('peças', 150, 200)]), [])
  const high = { ...cell('pelo tecido', 60, 200), baseline: 120, y: 80 }

  assert.deepEqual(looseNumbers([cell('7', 0, 40, true), high]), ['7 pelo tecido'])
})
