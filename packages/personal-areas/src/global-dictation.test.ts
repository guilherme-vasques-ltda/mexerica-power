import assert from 'node:assert/strict'
import test from 'node:test'

import {
  acceleratorFromKeys,
  acceleratorToCombo,
  DEFAULT_GLOBAL_DICTATION_ENABLED,
  DEFAULT_GLOBAL_DICTATION_SHORTCUT,
  isValidShortcut,
  parseGlobalDictationSettings,
} from './global-dictation.ts'

test('is on by default with a four-key shortcut, and settings fall back safely', () => {
  assert.equal(DEFAULT_GLOBAL_DICTATION_ENABLED, true)
  assert.equal(isValidShortcut(DEFAULT_GLOBAL_DICTATION_SHORTCUT), true)
  assert.equal(DEFAULT_GLOBAL_DICTATION_SHORTCUT.split('+').length, 4)
  assert.deepEqual(parseGlobalDictationSettings(null), {
    enabled: true,
    shortcut: DEFAULT_GLOBAL_DICTATION_SHORTCUT,
  })
  assert.deepEqual(parseGlobalDictationSettings({ enabled: false, shortcut: 'Space' }), {
    enabled: false,
    shortcut: DEFAULT_GLOBAL_DICTATION_SHORTCUT,
  })
  assert.deepEqual(
    parseGlobalDictationSettings({ enabled: true, shortcut: 'CommandOrControl+Shift+K' }),
    { enabled: true, shortcut: 'CommandOrControl+Shift+K' },
  )
})

test('refuses shortcuts without a modifier or with an unknown key', () => {
  assert.equal(isValidShortcut('Space'), false)
  assert.equal(isValidShortcut('D'), false)
  assert.equal(isValidShortcut('Shift+Shift+D'), false)
  assert.equal(isValidShortcut('Hyper+D'), false)
  assert.equal(isValidShortcut('CommandOrControl+Enter'), false)
  assert.equal(isValidShortcut('Alt+F9'), true)
})

test('builds accelerators from pressed keys per platform', () => {
  const keys = (patch: Partial<Parameters<typeof acceleratorFromKeys>[0]>) => ({
    key: 'd',
    code: 'KeyD',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...patch,
  })

  assert.equal(
    acceleratorFromKeys(keys({ metaKey: true, shiftKey: true }), true),
    'CommandOrControl+Shift+D',
  )
  assert.equal(
    acceleratorFromKeys(keys({ ctrlKey: true, altKey: true }), false),
    'CommandOrControl+Alt+D',
  )
  assert.equal(acceleratorFromKeys(keys({ ctrlKey: true }), true), 'Control+D')
  assert.equal(acceleratorFromKeys(keys({}), false), null)
  assert.equal(
    acceleratorFromKeys(keys({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }), false),
    null,
  )
  assert.equal(acceleratorToCombo('CommandOrControl+Alt+Shift+D'), 'mod+alt+shift+d')
})
