import assert from 'node:assert/strict'
import test from 'node:test'

import {
  claimNumberShortcuts,
  numberShortcutIndex,
  numberShortcutsClaimed,
  tabShortcutIndex,
} from './modelNumberShortcut.ts'

const key = (
  key: string,
  mods: Partial<Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>>,
) => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

test('⌘1…⌘9 on macOS and Ctrl+1…9 elsewhere pick a position', () => {
  assert.equal(numberShortcutIndex(key('1', { metaKey: true }), true), 0)
  assert.equal(numberShortcutIndex(key('9', { ctrlKey: true }), false), 8)
  assert.equal(numberShortcutIndex(key('1', { ctrlKey: true }), true), null)
  assert.equal(numberShortcutIndex(key('1', { metaKey: true }), false), null)
  assert.equal(numberShortcutIndex(key('1', { metaKey: true, shiftKey: true }), true), null)
  assert.equal(numberShortcutIndex(key('0', { metaKey: true }), true), null)
  assert.equal(numberShortcutIndex(key('a', { metaKey: true }), true), null)
})

test('the shell tab shortcut maps to the same position', () => {
  assert.equal(tabShortcutIndex('select-tab-3'), 2)
  assert.equal(tabShortcutIndex('new-tab'), null)
})

test('the picker holds the number keys only while it is open', () => {
  assert.equal(numberShortcutsClaimed(), false)
  const release = claimNumberShortcuts()

  assert.equal(numberShortcutsClaimed(), true)
  release()
  release()
  assert.equal(numberShortcutsClaimed(), false)
})
