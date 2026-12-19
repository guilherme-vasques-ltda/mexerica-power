// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { comboParts, comboText } from '../../lib/platform.ts'

import { SEND_AND_NEXT_COMBO, SEND_NOW_COMBO, resolveQuickSendShortcut } from './shortcuts.ts'

const enterBase = {
  key: 'Enter',
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  defaultPrevented: false,
}

const readyOpts = {
  mac: true,
  composing: false,
  readOnly: false,
  sendBlocked: false,
  sendDisabled: false,
  hasPayload: true,
  canSendNow: true,
  hasNextPending: true,
  hasDecisionCard: false,
}

test('mod+enter resolves to sendNow only when a turn can be steered', () => {
  assert.equal(resolveQuickSendShortcut({ ...enterBase, metaKey: true }, readyOpts), 'sendNow')
  assert.equal(
    resolveQuickSendShortcut({ ...enterBase, ctrlKey: true }, { ...readyOpts, mac: false }),
    'sendNow',
  )
  // Idle turn: must not steer or misfire.
  assert.equal(
    resolveQuickSendShortcut({ ...enterBase, metaKey: true }, { ...readyOpts, canSendNow: false }),
    null,
  )
  // Wrong modifier for platform.
  assert.equal(resolveQuickSendShortcut({ ...enterBase, ctrlKey: true }, readyOpts), null)
  assert.equal(
    resolveQuickSendShortcut({ ...enterBase, metaKey: true }, { ...readyOpts, mac: false }),
    null,
  )
})

test('mod+alt+enter resolves to sendAndNext even when idle or with no pending conversation', () => {
  assert.equal(
    resolveQuickSendShortcut({ ...enterBase, metaKey: true, altKey: true }, readyOpts),
    'sendAndNext',
  )
  assert.equal(
    resolveQuickSendShortcut(
      { ...enterBase, ctrlKey: true, altKey: true },
      { ...readyOpts, mac: false },
    ),
    'sendAndNext',
  )
  // Works even when idle (no running turn to steer).
  assert.equal(
    resolveQuickSendShortcut(
      { ...enterBase, metaKey: true, altKey: true },
      { ...readyOpts, canSendNow: false },
    ),
    'sendAndNext',
  )
  // Safe fallback: still resolves to sendAndNext when none pending (sends normally without navigating).
  assert.equal(
    resolveQuickSendShortcut(
      { ...enterBase, metaKey: true, altKey: true },
      { ...readyOpts, hasNextPending: false },
    ),
    'sendAndNext',
  )
})

test('mod+shift+enter is ignored because Electron reserves it for toggle-dock-expanded', () => {
  assert.equal(
    resolveQuickSendShortcut({ ...enterBase, metaKey: true, shiftKey: true }, readyOpts),
    null,
  )
  assert.equal(
    resolveQuickSendShortcut(
      { ...enterBase, ctrlKey: true, shiftKey: true },
      { ...readyOpts, mac: false },
    ),
    null,
  )
})

test('IME composition blocks both quick-send shortcuts', () => {
  const modEnter = { ...enterBase, metaKey: true }
  const modAltEnter = { ...enterBase, metaKey: true, altKey: true }

  assert.equal(resolveQuickSendShortcut({ ...modEnter, isComposing: true }, readyOpts), null)
  assert.equal(resolveQuickSendShortcut(modEnter, { ...readyOpts, composing: true }), null)
  assert.equal(resolveQuickSendShortcut({ ...modEnter, keyCode: 229 }, readyOpts), null)

  assert.equal(resolveQuickSendShortcut({ ...modAltEnter, isComposing: true }, readyOpts), null)
  assert.equal(resolveQuickSendShortcut(modAltEnter, { ...readyOpts, composing: true }), null)
  assert.equal(resolveQuickSendShortcut({ ...modAltEnter, keyCode: 229 }, readyOpts), null)
})

test('open decision card blocks mod+enter only; defaultPrevented blocks both', () => {
  const modEnter = { ...enterBase, metaKey: true }
  const modAltEnter = { ...enterBase, metaKey: true, altKey: true }

  assert.equal(resolveQuickSendShortcut(modEnter, { ...readyOpts, hasDecisionCard: true }), null)
  // With Alt held, decisionKeys only matches Digit1–9, so mod+alt+enter does not clash.
  assert.equal(
    resolveQuickSendShortcut(modAltEnter, { ...readyOpts, hasDecisionCard: true }),
    'sendAndNext',
  )
  assert.equal(resolveQuickSendShortcut({ ...modEnter, defaultPrevented: true }, readyOpts), null)
  assert.equal(
    resolveQuickSendShortcut({ ...modAltEnter, defaultPrevented: true }, readyOpts),
    null,
  )
})

test('empty, readOnly, sendBlocked, and sendDisabled block quick-send shortcuts', () => {
  const modEnter = { ...enterBase, metaKey: true }
  const modAltEnter = { ...enterBase, metaKey: true, altKey: true }

  for (const blocked of [
    { hasPayload: false },
    { readOnly: true },
    { sendBlocked: true },
    { sendDisabled: true },
  ]) {
    assert.equal(resolveQuickSendShortcut(modEnter, { ...readyOpts, ...blocked }), null)
    assert.equal(resolveQuickSendShortcut(modAltEnter, { ...readyOpts, ...blocked }), null)
  }
})

test('combo constants format cleanly for macOS and Windows/Linux', () => {
  assert.deepEqual(comboParts(SEND_NOW_COMBO, true), ['⌘', '↵'])
  assert.deepEqual(comboParts(SEND_NOW_COMBO, false), ['Ctrl', 'Enter'])
  assert.equal(comboText(SEND_NOW_COMBO, true), '⌘↵')
  assert.equal(comboText(SEND_NOW_COMBO, false), 'Ctrl+Enter')

  assert.deepEqual(comboParts(SEND_AND_NEXT_COMBO, true), ['⌘', '⌥', '↵'])
  assert.deepEqual(comboParts(SEND_AND_NEXT_COMBO, false), ['Ctrl', 'Alt', 'Enter'])
  assert.equal(comboText(SEND_AND_NEXT_COMBO, true), '⌥⌘↵')
  assert.equal(comboText(SEND_AND_NEXT_COMBO, false), 'Ctrl+Alt+Enter')
})
