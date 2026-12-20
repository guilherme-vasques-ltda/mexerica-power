import assert from 'node:assert/strict'
import test from 'node:test'

import { createLocalMeetingController } from './local-meeting.ts'

test('refuses to start local recording without explicit participant consent', () => {
  const controller = createLocalMeetingController()

  assert.throws(
    () =>
      controller.start({
        meetingId: 'm1',
        title: 'Client call',
        consentConfirmed: false,
      }),
    /consent/i,
  )
  assert.equal(controller.getState().phase, 'idle')
})

test('tracks local meeting lifecycle cleanly from recording to saved note', () => {
  const controller = createLocalMeetingController()

  controller.start({
    meetingId: 'm1',
    title: 'Client alignment',
    consentConfirmed: true,
    includeSystemAudio: true,
    nowMs: 1_000,
  })
  assert.equal(controller.isRecording(), true)
  const transcribing = controller.markTranscribing(61_000)

  assert.equal(transcribing.phase, 'transcribing')
  assert.equal(transcribing.durationMs, 60_000)
  assert.equal(controller.markSummarizing().phase, 'summarizing')
  const saved = controller.markSaved('note-123')

  assert.equal(saved.phase, 'saved')
  assert.equal(saved.noteId, 'note-123')
  assert.equal(controller.cancel().phase, 'idle')
})
