import assert from 'node:assert/strict'
import test from 'node:test'

import {
  acceleratorFromKeys,
  acceleratorToCombo,
  createGlobalDictationController,
  DEFAULT_GLOBAL_DICTATION_ENABLED,
  DEFAULT_GLOBAL_DICTATION_SHORTCUT,
  isValidShortcut,
  MAX_GLOBAL_DICTATION_MS,
  parseGlobalDictationSettings,
} from './global-dictation.ts'

test('starts disabled, pauses during local meetings, and enforces 5-minute safety cap', () => {
  let clock = 0
  let meetingRecording = false
  const copied: string[] = []
  const controller = createGlobalDictationController({
    inserter: {
      insertIntoFocused: async () => true,
      copyToClipboard: async (text) => {
        copied.push(text)
      },
    },
    isMeetingRecording: () => meetingRecording,
    now: () => clock,
  })

  assert.deepEqual(controller.start(), { ok: false, reason: 'disabled' })
  controller.configure({ enabled: true })
  meetingRecording = true
  assert.deepEqual(controller.start(), { ok: false, reason: 'meeting_active' })
  assert.equal(controller.getState().pausedForMeeting, true)

  meetingRecording = false
  assert.deepEqual(controller.start(), { ok: true })
  assert.equal(controller.hasTimedOut(), false)
  clock = MAX_GLOBAL_DICTATION_MS
  assert.equal(controller.hasTimedOut(), true)
  assert.equal(copied.length, 0)
})

test('falls back to clipboard rescue and keeps last transcript when insertion fails', async () => {
  const copied: string[] = []
  const controller = createGlobalDictationController({
    inserter: {
      insertIntoFocused: async () => false,
      copyToClipboard: async (text) => {
        copied.push(text)
      },
    },
    isMeetingRecording: () => false,
  })

  controller.configure({ enabled: true })
  controller.start()
  const result = await controller.finish('Send the updated quote tomorrow')

  assert.deepEqual(result, {
    kind: 'copied',
    text: 'Send the updated quote tomorrow',
    reason: 'insertion_unavailable',
  })
  assert.deepEqual(copied, ['Send the updated quote tomorrow'])
  assert.equal(await controller.copyLastDictation(), true)
  assert.equal(copied.length, 2)
})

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
