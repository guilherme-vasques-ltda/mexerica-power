import assert from 'node:assert/strict'
import test from 'node:test'

import { DEFAULT_GLOBAL_DICTATION_SHORTCUT } from '../../../../../packages/personal-areas/src/global-dictation.ts'

import {
  DEFAULT_SHOW_ON_SCREEN_SHORTCUT,
  isPanelAction,
  parseShowOnScreenSettings,
} from '../../../shared/mexerica/show-on-screen.ts'

test('on by default, with keys that are not the dictation ones', () => {
  assert.deepEqual(parseShowOnScreenSettings(null), {
    enabled: true,
    shortcut: DEFAULT_SHOW_ON_SCREEN_SHORTCUT,
  })
  assert.notEqual(DEFAULT_SHOW_ON_SCREEN_SHORTCUT, DEFAULT_GLOBAL_DICTATION_SHORTCUT)
})

test('a saved choice survives and a bare key never does', () => {
  assert.deepEqual(parseShowOnScreenSettings({ enabled: false, shortcut: 'Alt+Shift+X' }), {
    enabled: false,
    shortcut: 'Alt+Shift+X',
  })
  assert.equal(
    parseShowOnScreenSettings({ shortcut: 'X' }).shortcut,
    DEFAULT_SHOW_ON_SCREEN_SHORTCUT,
  )
})

test('only the known panel actions reach the session', () => {
  assert.equal(isPanelAction({ kind: 'send', text: 'Oi', revision: 0 }), true)
  assert.equal(isPanelAction({ kind: 'cancel' }), true)
  for (const bad of [null, 'send', { kind: 'send' }, { kind: 'send', text: 'Oi' }, { kind: 'run' }])
    assert.equal(isPanelAction(bad), false)
})
