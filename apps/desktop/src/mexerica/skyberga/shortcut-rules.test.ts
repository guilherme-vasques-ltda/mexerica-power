import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  comboFromEvent,
  DEFAULT_SHORTCUTS,
  normalizeCombo,
  shortcutProblem,
  shortcutProblemText,
  shortcutText,
} from './shortcut-rules.ts'

const key = (name: string, code: string, held: string[] = []) => ({
  key: name,
  code,
  ctrlKey: held.includes('ctrl'),
  altKey: held.includes('alt'),
  shiftKey: held.includes('shift'),
  metaKey: held.includes('mod'),
})

test('the defaults are accepted and do not touch VoiceOver', () => {
  assert.equal(DEFAULT_SHORTCUTS.pointAndAsk, 'ctrl+shift')
  assert.equal(shortcutProblem(DEFAULT_SHORTCUTS.pointAndAsk), null)
  assert.equal(
    shortcutProblem(DEFAULT_SHORTCUTS.focusHud, [
      { combo: DEFAULT_SHORTCUTS.pointAndAsk, name: 'Point and Ask' },
    ]),
    null,
  )
})

test('any combination with Control and Option together is refused', () => {
  for (const combo of [
    'ctrl+alt',
    'alt+ctrl',
    'ctrl+alt+shift',
    'ctrl+alt+mod',
    'ctrl+alt+k',
    'ctrl+alt+space',
    'ctrl+alt+shift+mod+p',
    'Ctrl + Alt + F5',
  ])
    assert.deepEqual(shortcutProblem(combo), { problem: 'voiceover' }, combo)
  assert.equal(
    shortcutProblemText({ problem: 'voiceover' }, 'pt-BR'),
    'Control + Option pertence ao VoiceOver. Escolha outra combinação.',
  )
  // Either one alone, with something else, is fine.
  assert.equal(shortcutProblem('ctrl+shift+k'), null)
  assert.equal(shortcutProblem('alt+shift+k'), null)
})

test('one modifier alone, a bare key and Shift plus a key are too little', () => {
  for (const combo of ['ctrl', 'shift', 'mod', 'k', 'f5', 'shift+k', 'space', ''])
    assert.deepEqual(shortcutProblem(combo), { problem: 'too_few' }, combo)
  assert.equal(shortcutProblem('ctrl+k'), null)
  assert.equal(shortcutProblem('shift+mod'), null)
})

test('reserved keys and the shortcuts macOS already uses are refused', () => {
  for (const combo of ['esc', 'ctrl+shift+esc', 'capslock', 'mod+capslock', 'fn'])
    assert.deepEqual(shortcutProblem(combo), { problem: 'reserved' }, combo)
  for (const combo of ['mod+space', 'ctrl+space', 'mod+tab', 'mod+q', 'shift+mod+4', 'mod+shift+4'])
    assert.deepEqual(shortcutProblem(combo), { problem: 'system' }, combo)
})

test('a shortcut cannot repeat the other Skyberga shortcut, however it is spelled', () => {
  const others = [{ combo: 'ctrl+shift+space', name: 'Bring focus to Skyberga' }]
  const verdict = shortcutProblem('shift+ctrl+space', others)

  assert.deepEqual(verdict, { problem: 'duplicate', name: 'Bring focus to Skyberga' })
  assert.equal(shortcutProblemText(verdict, 'en'), 'Already in use by “Bring focus to Skyberga”.')
  assert.equal(shortcutProblemText(null), '')
})

test('a key event becomes a combo by the physical key, with the modifiers in one order', () => {
  assert.equal(comboFromEvent(key('Control', 'ControlLeft', ['ctrl'])), 'ctrl')
  assert.equal(comboFromEvent(key('Shift', 'ShiftLeft', ['shift', 'ctrl'])), 'ctrl+shift')
  assert.equal(comboFromEvent(key(' ', 'Space', ['shift', 'ctrl'])), 'ctrl+shift+space')
  // With Option held the character is "˚"; the key is still K.
  assert.equal(comboFromEvent(key('˚', 'KeyK', ['alt', 'mod'])), 'alt+mod+k')
  assert.equal(comboFromEvent(key('Escape', 'Escape')), 'esc')
  assert.equal(normalizeCombo('mod+shift+ctrl+K'), 'ctrl+shift+mod+k')
})

test('a shortcut reads in Apple order, with the space bar named in the language', () => {
  assert.equal(shortcutText('ctrl+shift', 'en'), '⌃⇧')
  assert.equal(shortcutText('shift+ctrl+space', 'pt-BR'), '⌃⇧Espaço')
  assert.equal(shortcutText('ctrl+shift+space', 'en'), '⌃⇧Space')
})
