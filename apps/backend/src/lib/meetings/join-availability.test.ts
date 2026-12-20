import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { resolveMeetingToolModule } from '@/lib/claude-code-preview/preview-tools/meetings'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { meetingJoinAvailability } from './join-availability'

const db = portabilityDb()
const fallback = { ...config.meetings }

useDb({ db: () => db })

afterEach(() => {
  db.rows('mexerica_meeting_byok_accounts').length = 0
  config.meetings.newJoinsPaused = fallback.newJoinsPaused
  config.meetings.recall = fallback.recall
})

test('the team key is scoped, rejected keys are not advertised, and pauses hide join', async () => {
  config.meetings.recall = undefined
  config.meetings.newJoinsPaused = false
  const binding = { teamId: 'one', keyRejectedAt: undefined as Date | undefined }

  db.rows('mexerica_meeting_byok_accounts').push(binding)
  expect(await meetingJoinAvailability('one')).toBe('team')
  expect(await meetingJoinAvailability('two')).toBe('not_configured')
  expect((await resolveMeetingToolModule({ teamId: 'one' })).definitions).toContainEqual(
    expect.objectContaining({ name: 'meeting_join' }),
  )
  binding.keyRejectedAt = new Date()
  expect(await meetingJoinAvailability('one')).toBe('key_rejected')
  config.meetings.newJoinsPaused = true
  expect(await meetingJoinAvailability('one')).toBe('paused')
  expect((await resolveMeetingToolModule({ teamId: 'one' })).definitions).not.toContainEqual(
    expect.objectContaining({ name: 'meeting_join' }),
  )
})
