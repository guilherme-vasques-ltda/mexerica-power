import { describe, expect, test } from 'bun:test'

import { agentConversations } from '@/lib/agent/db/shared'

import { recoverProtectedAutoArchives, safelyArchiveIdle } from './archive'
import {
  deliver,
  get,
  list,
  mergeVerification,
  old,
  prepareFixture,
  pull,
  task,
  teamId,
  userId,
} from './merge-test-fixture'
import { workState } from './work'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const green = {
  id: 2,
  name: 'CI',
  status: 'completed',
  conclusion: 'success',
  check_suite: { id: 22 },
}
const unavailable = { forceNew: true, openabSessionId: 'legacy-placeholder', runtimeUrl: '' }
const onlyUnarchived = (sessionId: string) => ({ sessionId, archivedAt: { $exists: false } })

describe.skipIf(!enabled)('Task archive protection without proof of completion', () => {
  if (enabled) prepareFixture()

  for (const check of [
    { status: 'completed', conclusion: 'failure' },
    { status: 'in_progress', conclusion: null },
  ]) {
    test(`a ${check.conclusion ?? check.status} check cannot be masked by a green check with the same name`, async () => {
      const sessionId = await task()

      mergeVerification.checks = [{ ...green, ...check, id: 1, check_suite: { id: 11 } }, green]
      await deliver()
      expect((await get(sessionId))?.linkedResources?.[0]?.state).toBe('merged')
      expect((await get(sessionId))?.taskCompletion).toBeUndefined()
      expect(await safelyArchiveIdle(onlyUnarchived(sessionId), new Date())).toBe(0)
      expect(await list(userId, 'active')).toEqual([sessionId])
    })
  }

  test('a pending check that appears during archiving restores the Task before cleanup', async () => {
    const sessionId = await task({ linkedResources: [pull] })
    let observedArchive = false

    mergeVerification.checks = [green]
    mergeVerification.duringVerification = async () => {
      if (!(await get(sessionId))?.archivedAt) return
      observedArchive = true
      mergeVerification.checks = [
        { ...green, id: 1, status: 'queued', conclusion: null, check_suite: { id: 11 } },
        green,
      ]
    }
    expect(await safelyArchiveIdle(onlyUnarchived(sessionId), new Date())).toBe(0)
    expect(observedArchive).toBe(true)
    expect((await get(sessionId))?.archiveHomePendingEpochs).toEqual([])
    expect((await get(sessionId))?.archiveTriggersPendingAt).toBeUndefined()
    expect(await list(userId, 'active')).toEqual([sessionId])
  })

  test('the sweep restores an auto archive when work is unknown, but leaves manual and clear archives', async () => {
    const archived = {
      archivedAt: old,
      archiveLog: [{ source: 'auto_archive' as const, archived: true, at: old }],
    }
    const restored = await task({
      ...archived,
      claudeCodePreview: unavailable,
      linkedResources: [],
    })
    const manual = await task({
      ...archived,
      archiveLog: [...archived.archiveLog, { source: 'user', archived: true, at: old }],
      claudeCodePreview: unavailable,
      linkedResources: [],
    })
    const clear = await task({ ...archived, linkedResources: [] })
    const row = await get(restored)

    if (!row) throw new Error('Missing archive fixture')
    expect(await workState(row)).toBe('unknown')
    await recoverProtectedAutoArchives({ teamId })
    expect((await get(restored))?.archivedAt).toBeUndefined()
    expect((await get(restored))?.archiveLog?.at(-1)?.source).toBe('auto_archive_recovery')
    expect((await get(manual))?.archivedAt).toEqual(old)
    expect((await get(clear))?.archivedAt).toEqual(old)
    expect(await safelyArchiveIdle(onlyUnarchived(restored), new Date())).toBe(0)
    expect(await list(userId, 'active')).toEqual([restored])
  })

  test('a runtime that becomes unobservable after the archive flag does not leave the Task hidden', async () => {
    const sessionId = await task({ linkedResources: [pull] })
    let observedArchive = false

    mergeVerification.duringVerification = async () => {
      if (!(await get(sessionId))?.archivedAt) return
      observedArchive = true
      await agentConversations().updateOne(
        { sessionId },
        { $set: { claudeCodePreview: unavailable } },
      )
    }
    expect(await safelyArchiveIdle(onlyUnarchived(sessionId), new Date())).toBe(0)
    expect(observedArchive).toBe(true)
    expect((await get(sessionId))?.archiveHomePendingEpochs).toEqual([])
    expect((await get(sessionId))?.archiveTriggersPendingAt).toBeUndefined()
    expect(await list(userId, 'active')).toEqual([sessionId])
  })
})
