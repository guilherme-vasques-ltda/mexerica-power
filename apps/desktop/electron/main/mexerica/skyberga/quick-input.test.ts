// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { isQuickInput, isQuickShortcut, QUICK_SHORTCUTS, quickScrollInput } from './quick-input.ts'
import { shortcutFor } from './quick-runner-types.ts'

const forbidden = [
  'cmd+q',
  'cmd+w',
  'cmd+shift+w',
  'cmd+backspace',
  'cmd+delete',
  'delete',
  'backspace',
  'return',
  'enter',
  'cmd+return',
  'cmd+a',
  'cmd+v',
  'space',
  'tab',
]

test('the closed shortcut list refuses quit, close, delete and confirm keys', () => {
  for (const keys of forbidden) assert.equal(isQuickShortcut(keys), false, keys)
  for (const keys of QUICK_SHORTCUTS) assert.equal(isQuickShortcut(keys), true, keys)
  assert.equal(isQuickShortcut(undefined), false)
})

test('every shortcut the runner builds on macOS is in the closed list', () => {
  const intents = [
    ...(['next', 'prev', 'new'] as const).map((action) => ({ kind: 'tab' as const, action })),
    ...(['in', 'out', 'reset'] as const).map((action) => ({ kind: 'zoom' as const, action })),
    ...(['back', 'forward', 'reload', 'undo'] as const).map((action) => ({
      kind: 'history' as const,
      action,
    })),
  ]

  for (const intent of intents) {
    const shortcut = shortcutFor(intent, 'darwin')

    assert.ok(isQuickShortcut(shortcut), shortcut)
    assert.ok(!forbidden.includes(shortcut), shortcut)
  }
})

test('the Swift executor allows exactly the same shortcuts as main', () => {
  const swift = readFileSync(
    new URL('../../../../local-runtime/skyberga-executor.swift', import.meta.url),
    'utf8',
  )
  const start = swift.indexOf('static let allowed: [String: Shortcut] = [')
  const table = start < 0 ? '' : swift.slice(start, swift.indexOf('\n    ]', start))
  const keys = [...table.matchAll(/^ {8}"([^"\n]+)": Shortcut\(/gm)].map((m) => m[1])

  assert.deepEqual([...keys].sort(), [...QUICK_SHORTCUTS].sort())
})

test('scroll maps notches to window lines and single pages to Page Up/Down', () => {
  assert.deepEqual(quickScrollInput({ direction: 'down', unit: 'notches', amount: 3 }), {
    action: 'window_scroll',
    direction: 'down',
    amount: 3,
  })
  assert.deepEqual(quickScrollInput({ direction: 'up', unit: 'page', amount: 1 }), {
    action: 'keys',
    keys: 'pageup',
  })
  assert.equal(quickScrollInput({ direction: 'left', unit: 'notches', amount: 3 }), null)
  assert.equal(quickScrollInput({ direction: 'down', unit: 'notches', amount: 11 }), null)
  assert.equal(quickScrollInput({ direction: 'down', unit: 'page', amount: 2 }), null)
})

test('window scroll accepts whole amounts from 1 to 10 and paste needs bounded text', () => {
  for (const amount of [1, 10]) {
    assert.equal(isQuickInput({ action: 'window_scroll', direction: 'up', amount }), true)
  }
  for (const amount of [0, 11, 1.5, Number.NaN]) {
    assert.equal(isQuickInput({ action: 'window_scroll', direction: 'up', amount }), false)
  }
  assert.equal(isQuickInput({ action: 'paste', text: '' }), false)
  assert.equal(isQuickInput({ action: 'paste', text: 'x'.repeat(257) }), false)
  assert.equal(isQuickInput({ action: 'paste', text: 'receita' }), true)
})
