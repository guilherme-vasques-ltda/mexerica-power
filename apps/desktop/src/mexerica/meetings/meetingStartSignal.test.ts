import assert from 'node:assert/strict'
import test from 'node:test'

import { announceMeetingStarting, onMeetingStarting } from './meetingStartSignal.ts'

test('a meeting start reaches every listener until it unsubscribes', () => {
  let calls = 0
  const off = onMeetingStarting(() => {
    calls += 1
  })

  announceMeetingStarting()
  off()
  announceMeetingStarting()
  assert.equal(calls, 1)
})
