import { randomUUID } from 'node:crypto'
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { resourceLinks } from '@/lib/agent/db/resource-links'
import { agentConversations } from '@/lib/agent/db/shared'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { verifiedMergedPull } from '@/lib/agent/github-pull-health'
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'
import { routeResourceWebhook } from '@/lib/agent/resource-webhook'
import { viewerLifecycle } from '@/mexerica/conversation-lifecycle/view'
import { wakeConversationLifecycle } from '@/mexerica/conversation-lifecycle/wake'
import { teamByosBindings, userTeamSidebarFavorites } from '@/models'

import { readTaskCompletionPreference, writeTaskCompletionPreference } from './account'
import { recoverProtectedAutoArchives, safelyArchiveIdle } from './archive'
import { settleFromMergedPull } from './merge'
import { canAutomaticallySettle } from './verify'
import { workState } from './work'
import {
  team,
  outsider,
  teamId,
  userId,
  memberId,
  mergedAt,
  old,
  pull,
  github,
  task,
  get,
  deliver,
  list,
  route,
  prepareFixture,
  mergeVerification,
} from './merge-test-fixture'

const enabled = Boolean(process.env.TEST_MONGODB_URI)

describe.skipIf(!enabled)('protected personal completion in Mongo', () => {
  if (enabled) prepareFixture()

  test('durable for two members without online clients, private projection, scoped undo and replay', async () => {
    const session = await task()

    await deliver()
    const row = (await get(session))!

    expect(row.linkedResources?.[0]?.state).toBe('merged')
    expect(await resourceCredentialAllowed(row, pull)).toBe(true)
    expect(
      await verifiedMergedPull(12, pull.repository!, 56, pull.resourceId, new Date(mergedAt)),
    ).toBe(true)
    expect(await canAutomaticallySettle(row, pull, userId, new Date(mergedAt), new Date())).toBe(
      true,
    )
    expect(await workState(row)).toBe('clear')
    expect(row.taskCompletion?.members).toEqual([userId, memberId])

    expect(await list(userId, 'active')).toEqual([])
    expect(await list(userId, 'settled')).toEqual([session])
    expect(await list(memberId, 'settled', 'shared')).toEqual([session])
    expect((await get(session))?.archivedAt).toBeUndefined()
    const status = await route(session, userId)

    expect(await status.json()).toHaveProperty('lifecycle.automaticCompletion', {
      completedAt: mergedAt,
      never: false,
    })
    expect(
      (await route(session, outsider.toHexString(), { automaticCompletion: 'never' })).status,
    ).toBe(404)
    expect(
      (
        await route(session, userId, {
          automaticCompletion: 'undo',
          completedAt: old.toISOString(),
        })
      ).status,
    ).toBe(200)
    expect(await list(userId, 'settled')).toEqual([session])
    expect(
      (await route(session, userId, { automaticCompletion: 'undo', completedAt: mergedAt })).status,
    ).toBe(200)
    await deliver()
    expect(await list(userId, 'active')).toEqual([session])
    expect(await list(memberId, 'settled', 'shared')).toEqual([session])
  })

  test('default, opt-out and per-task opt-out do not change a teammate', async () => {
    const session = await task()

    expect(await readTaskCompletionPreference(userId)).toEqual({ automaticTaskCompletion: true })
    await writeTaskCompletionPreference(userId, { automaticTaskCompletion: false })
    expect((await route(session, memberId, { automaticCompletion: 'never' })).status).toBe(200)
    await deliver()
    expect(await list(userId, 'active')).toEqual([session])
    expect(await list(memberId, 'active', 'shared')).toEqual([session])
    expect(
      (await route(session, memberId, { automaticCompletion: 'allow', completedAt: mergedAt }))
        .status,
    ).toBe(400)
    expect((await route(session, memberId, { automaticCompletion: 'allow' })).status).toBe(200)
  })

  test('visible again after an offline client returns to a new question and never hidden by replay', async () => {
    const session = await task()

    await deliver()
    await agentConversations().updateOne(
      { sessionId: session },
      {
        $set: { inputRequests: [{ id: 'q', status: 'open', question: 'Choose a date' }] } as never,
      },
    )

    expect(await list(userId, 'active')).toEqual([session])
    expect(await list(memberId, 'active', 'shared')).toEqual([session])
    await agentConversations().updateOne({ sessionId: session }, { $unset: { inputRequests: '' } })
    await deliver()
    expect(await list(userId, 'active')).toEqual([session])
  })

  test('refuses unmerged, failed or branch with an unfinished review and unknown result', async () => {
    const session = await task()

    mergeVerification.answer = { ...github, merged: false }
    await deliver()
    mergeVerification.failedChecks = true
    mergeVerification.answer = github
    await deliver()
    mergeVerification.failedChecks = false
    mergeVerification.answer = { ...github, requested_reviewers: [{}] }
    await deliver()
    expect(await list(userId, 'active')).toEqual([session])
    expect((await get(session))?.taskCompletion).toBeUndefined()
  })

  test('a late failed check resurfaces a confirmed Task, even without a new webhook', async () => {
    const session = await task()

    await deliver()
    expect(await list(userId, 'settled')).toEqual([session])

    mergeVerification.failedChecks = true
    expect(await list(userId, 'active')).toEqual([session])
    mergeVerification.failedChecks = false
    await deliver()
    expect(await list(memberId, 'active', 'shared')).toEqual([session])
  })

  test('a polled list keeps a proof until an event about it, and never past a lost permission', async () => {
    const session = await task()
    const polled = async (viewer = userId) =>
      (await viewerLifecycle((await get(session))!, viewer, true, true)).automaticCompletion

    await deliver()
    expect(await polled()).toBeDefined()
    mergeVerification.failedChecks = true
    expect(await polled()).toBeDefined()
    await teamByosBindings().updateOne(
      { _id: team },
      { $set: { 'githubInstallations.0.access.memberAllowList': [userId] } },
    )
    try {
      expect(await polled(memberId)).toBeUndefined()
      expect(await polled()).toBeDefined()
    } finally {
      await teamByosBindings().updateOne(
        { _id: team },
        { $unset: { 'githubInstallations.0.access': '' } },
      )
    }
    await routeResourceWebhook(
      'check_suite',
      {
        action: 'completed',
        installation: { id: 12 },
        repository: { id: 34, full_name: 'acme/example' },
        check_suite: { pull_requests: [], status: 'completed', conclusion: 'failure' },
      },
      'late-failure-fixture',
    )
    expect(await polled()).toBeUndefined()
    expect((await get(session))?.taskCompletion?.members).toEqual([])
  })

  test('GitHub out of quota shows the Task again but keeps its completion for later', async () => {
    const session = await task()

    await deliver()
    mergeVerification.limited = true
    expect(await list(userId, 'active')).toEqual([session])
    expect((await get(session))?.taskCompletion?.members).toEqual([userId, memberId])
    mergeVerification.limited = false
    expect(await list(userId, 'settled')).toEqual([session])
  })

  test('revoking a shared member’s GitHub access does not uncomplete the owner', async () => {
    const session = await task()

    await deliver()
    expect(await list(memberId, 'settled', 'shared')).toEqual([session])
    await teamByosBindings().updateOne(
      { _id: team },
      { $set: { 'githubInstallations.0.access.memberAllowList': [userId] } },
    )
    try {
      expect(await list(memberId, 'active', 'shared')).toEqual([session])
      expect(await list(userId, 'settled')).toEqual([session])
    } finally {
      await teamByosBindings().updateOne(
        { _id: team },
        { $unset: { 'githubInstallations.0.access': '' } },
      )
    }
  })

  test('racing archive cannot hide a late approval, and old auto archives with pending work are repaired', async () => {
    const session = await task()

    mergeVerification.duringVerification = () =>
      agentConversations().updateOne(
        { sessionId: session },
        {
          $set: { approvalCards: [{ status: 'waiting' }] } as never,
        },
      )
    await Promise.all([
      deliver(),
      safelyArchiveIdle({ sessionId: session, archivedAt: { $exists: false } }, new Date()),
    ])
    expect(await list(userId, 'active')).toEqual([session])
    expect((await get(session))?.taskCompletion).toBeUndefined()
    await agentConversations().updateOne(
      { sessionId: session },
      {
        $set: {
          archivedAt: old,
          archiveLog: [{ source: 'auto_archive', archived: true, at: old }],
        },
      },
    )
    await recoverProtectedAutoArchives({ teamId })
    expect(await list(userId, 'active')).toEqual([session])
    expect((await get(session))?.approvalCards?.[0]?.status).toBe('waiting')
  })

  test('listing Active never sweeps the archive; an approval event restores the Task', async () => {
    const session = await task()
    const archiveLog = [{ source: 'auto_archive' as const, archived: true, at: old }]

    await agentConversations().updateOne(
      { sessionId: session },
      { $set: { archivedAt: old, archiveLog } },
    )
    expect(await list(userId, 'active')).toEqual([])
    expect((await get(session))?.archivedAt).toEqual(old)
    await wakeConversationLifecycle(session, 'approval')
    expect((await get(session))?.archivedAt).toBeUndefined()
    expect(await list(userId, 'active')).toEqual([session])
  })

  test('a delayed webhook cannot hide activity after the merge, and another PR blocks split storage', async () => {
    const newer = await task({ lastActiveAt: new Date() })
    const split = await task({ linkedResources: undefined, resourceLinkRevision: 1 })
    const row = (await get(split))!

    await resourceLinks().insertMany([
      { conversationId: row._id!, sessionId: split, teamId, resource: pull },
      {
        conversationId: row._id!,
        sessionId: split,
        teamId,
        resource: { ...pull, id: randomUUID(), key: 'github/12/34/57', state: 'open' },
      },
    ])
    await deliver()
    expect(await list(userId, 'active')).toEqual(expect.arrayContaining([newer, split]))
    expect((await get(split))?.taskCompletion).toBeUndefined()
  })

  test('an approval written after the archive flag restores the Task before cleanup', async () => {
    const sessionId = await task({ linkedResources: [pull] })
    let observedArchive = false

    mergeVerification.duringVerification = async () => {
      if (!(await get(sessionId))?.archivedAt) return
      observedArchive = true
      await agentConversations().updateOne(
        { sessionId },
        { $set: { approvalCards: [{ status: 'waiting' }] } as never },
      )
    }
    expect(await safelyArchiveIdle({ sessionId, archivedAt: { $exists: false } }, new Date())).toBe(
      0,
    )
    expect(observedArchive).toBe(true)
    expect((await get(sessionId))?.archiveHomePendingEpochs).toEqual([])
    expect((await get(sessionId))?.archiveTriggersPendingAt).toBeUndefined()
    expect(await list(userId, 'active')).toEqual([sessionId])
  })

  test('queued work, a snooze and a pin leave the correct personal lists alone', async () => {
    const session = await task({
      linkedResources: [pull],
      memberSnoozedUntil: { [memberId]: new Date(Date.now() + 60_000) },
    })
    const queue = pendingKey(userId, session)

    localQueues.set(queue, [{} as never])
    try {
      await settleFromMergedPull(session, pull, 'queue-fixture')
      expect((await get(session))?.taskCompletion).toBeUndefined()
    } finally {
      localQueues.delete(queue)
    }
    await userTeamSidebarFavorites().insertOne({
      _id: new ObjectId(),
      teamId: team,
      userId,
      revision: 1,
      createdAt: old,
      updatedAt: old,
      entries: [{ label: 'Task', key: `agent-session:${session}` }],
    })
    await settleFromMergedPull(session, pull, 'pin-fixture')
    expect((await get(session))?.taskCompletion).toBeUndefined()
  })
})
