import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createGlobalDictationController,
  MAX_GLOBAL_DICTATION_MS,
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
