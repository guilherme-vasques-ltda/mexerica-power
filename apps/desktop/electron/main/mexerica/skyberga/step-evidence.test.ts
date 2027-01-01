// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { numbersShown, watchFor, windowTrace } from './step-evidence.ts'

import type { AxSnapshot } from './ax-resolver.ts'

type Traced = Parameters<typeof windowTrace>[0]
const window = (
  nodes: AxSnapshot['nodes'],
  over: Partial<Pick<AxSnapshot, 'windowTitle' | 'windowFrame'>> = {},
): Traced => ({
  windowTitle: 'Notes',
  windowFrame: { x: 10, y: 10, width: 400, height: 300 },
  nodes,
  ...over,
})
const button = (label: string, y = 20): AxSnapshot['nodes'][number] => ({
  index: 1,
  parent_index: null,
  depth: 1,
  role: 'AXButton',
  label,
  frame: { x: 20, y, width: 80, height: 20 },
})
const same = (a: Traced, b: Traced) => windowTrace(a) === windowTrace(b)

test('a new control, a new label, a scroll and a new title are changes', () => {
  const before = window([button('Send')])

  assert.equal(same(before, window([button('Send')])), true)
  assert.equal(same(before, window([button('Send'), button('Undo')])), false)
  assert.equal(same(before, window([button('Sent')])), false)
  assert.equal(same(before, window([button('Send', 60)])), false)
  assert.equal(same(before, window([button('Send')], { windowTitle: 'Inbox' })), false)
})

test('a clock that ticks and a window that moved are not proof of a step', () => {
  const before = window([button('10:41'), button('Send')])

  assert.equal(same(before, window([button('10:42'), button('Send')])), true)
  assert.equal(same(window([button('7')]), window([button('77')])), false)
  assert.equal(
    same(
      window([button('Send')]),
      window([{ ...button('Send'), frame: { x: 120, y: 120, width: 80, height: 20 } }], {
        windowFrame: { x: 110, y: 110, width: 400, height: 300 },
      }),
    ),
    true,
  )
})

test('watching stops at the first sign, at the time limit and when the session stops', async () => {
  const { signal } = new AbortController()
  let looks = 0

  assert.equal(await watchFor(() => (++looks === 3 ? 'seen' : null), signal, { pollMs: 1 }), 'seen')
  assert.equal(looks, 3)
  assert.equal(await watchFor(() => null, signal, { watchMs: 20, pollMs: 5 }), null)
  const stop = new AbortController()

  setTimeout(() => stop.abort(), 10)
  const started = performance.now()

  assert.equal(await watchFor(() => null, stop.signal, { watchMs: 5000, pollMs: 2000 }), null)
  assert.ok(performance.now() - started < 1000)
})

test('a number shown that got longer is a change, and a clock or a word shown is not', () => {
  const shows = (text: string): Traced => ({
    ...window([button('7')]),
    numbers: numbersShown([{ role: 'AXGroup' }, { role: 'AXStaticText', value: text }]),
  })

  assert.equal(same(shows('\u200e7'), shows('\u200e77')), false)
  assert.equal(same(shows('77'), shows('77\u200e+')), false)
  assert.equal(same(shows('10:41'), shows('10:42')), true)
  assert.equal(same(shows('Ana is writing'), shows('Sent at 10:42')), true)
  assert.equal(numbersShown([{ role: 'AXStaticText', value: '4127 + Ana' }]), '')
  assert.equal(numbersShown([{ role: 'AXStaticText', label: '1.204,50' }]), '#.###,##')
  assert.equal(numbersShown(undefined), '')
})
