import assert from 'node:assert/strict'
import test from 'node:test'

import { createLocalMeetingController } from './local-meeting.ts'

test('refuses to start local recording without explicit participant consent', () => {
  const controller = createLocalMeetingController()

  assert.throws(
    () =>
      controller.start({
        title: 'Client call',
        consentConfirmed: false,
      }),
    /consent/i,
  )
  assert.equal(controller.isRecording(), false)
})

test('tracks local meeting lifecycle cleanly from recording to saved note', () => {
  const controller = createLocalMeetingController()

  controller.start({
    title: 'Client alignment',
    consentConfirmed: true,
    nowMs: 1_000,
  })
  assert.equal(controller.isRecording(), true)
  const transcribing = controller.markTranscribing(61_000)

  assert.equal(transcribing.phase, 'transcribing')
  assert.equal(transcribing.durationMs, 60_000)
  assert.equal(controller.markSaved().phase, 'saved')
  assert.equal(controller.cancel().phase, 'idle')
})
