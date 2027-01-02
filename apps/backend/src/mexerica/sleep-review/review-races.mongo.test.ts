import { DelayedError } from 'bullmq'
import { describe, expect, mock, test } from 'bun:test'

import { agentConversations } from '@/lib/agent/db'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { teams, users } from '@/lib/identity/shared'
import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { TurnRequeueDeferredError } from '@/mexerica/bot-dispatch/deferred-requeue'
import {
  findGithubConfirmationComment,
  GITHUB_COMMENT_POST_TIMEOUT_MS,
  postGithubConfirmationComment,
} from '@/mexerica/bot-dispatch/github-api'
import { BotDispatchTransientError } from '@/mexerica/bot-dispatch/idempotency'
import { executeBotDispatchTurn } from '@/mexerica/bot-dispatch/turn-executor'
import { BOT_DISPATCH_TEAM_DATA } from '@/mexerica/team-data/bot-dispatch-data'
import { deletionRequests } from '@/mexerica/team-data/origin/account-teams'

import { sleepingBox } from './asleep'
import { beforeMachine } from './review'
import { deviceId, fixture, owner, ownerId, team, useReviewFixtures } from './review-fixtures'
import { boxConnected, insertReview, sleepReviews } from './store'

import type { BotDispatchExecutorDeps } from '@/mexerica/bot-dispatch/turn-executor'
import type { BotDispatchTurnJob } from '@/lib/agent/thread-queue'

function workerDeps(job: BotDispatchTurnJob): Partial<BotDispatchExecutorDeps> {
  return {
    hasPendingMessage: async () => false,
    claimSessionRun: async () => () => {},
    checkCredentialAllowed: async () => true,
    resolveVerifiedActor: async () => job.verifiedActorUserId,
    checkGithubWrite: async () => 'allowed',
    reconcileSessionDelivery: async () => 'reconciled',
  }
}

const botAuthor = { login: 'mexerica[bot]', type: 'Bot' }

type Comment = { id: number; body: string; created_at: string; user: typeof botAuthor }

describe.skipIf(!process.env.TEST_MONGODB_URI)('sleep review races', () => {
  useReviewFixtures()
  useByosGithub({
    getInstallationToken: async () => ({ token: 'test-token', expiresAt: new Date() }),
  })
  const installGithub = useGithubHttp({})

  test('waits out a timed-out POST and removes its late duplicate after publishing again', async () => {
    const { job, deps, run, row, messages } = await fixture()
    let clock = Date.now()
    let delayed: Comment | undefined
    let scans = 0
    let posts = 0
    const comments: Comment[] = []
    const deleted: number[] = []

    installGithub({
      githubFetch: async (url, init) => {
        if (init?.method === 'POST') {
          posts += 1
          if (typeof init.body !== 'string') throw new Error('Expected a JSON comment')
          const { body } = JSON.parse(init.body) as { body: string }
          const comment = {
            id: posts,
            body,
            created_at: new Date(clock).toISOString(),
            user: botAuthor,
          }

          if (posts === 1) {
            delayed = comment
            clock += GITHUB_COMMENT_POST_TIMEOUT_MS
            throw new Error('GitHub POST timed out')
          }
          comments.push(comment)

          return Response.json({ id: 2 })
        }
        if (init?.method === 'DELETE') {
          const id = Number(new URL(url).pathname.split('/').at(-1))

          deleted.push(id)
          comments.splice(
            comments.findIndex((comment) => comment.id === id),
            1,
          )

          return new Response(null, { status: 204 })
        }
        scans += 1

        return Response.json(comments)
      },
    })
    const delivery = {
      now: () => new Date(clock),
      postComment: postGithubConfirmationComment,
      findComment: (
        ...[id, repo, number, marker, opts]: Parameters<typeof findGithubConfirmationComment>
      ) =>
        findGithubConfirmationComment(id, repo, number, marker, { ...opts, appSlug: 'mexerica' }),
    }

    await expect(run(delivery)).rejects.toBeInstanceOf(BotDispatchTransientError)
    const firstRetry = (await row())!.commentRetryAt!

    expect(+firstRetry - clock).toBeGreaterThan(GITHUB_COMMENT_POST_TIMEOUT_MS)
    clock += GITHUB_COMMENT_POST_TIMEOUT_MS
    const moveToDelayed = mock(async () => {})
    const runTurn = mock(async () => 'end_turn')

    await expect(
      executeBotDispatchTurn({ data: job, moveToDelayed }, 'worker', {
        ...workerDeps(job),
        beforeMachine: (conversation, jobData, { revalidate }) =>
          beforeMachine(conversation, jobData, { ...deps, ...delivery, revalidate }),
        runTurn,
      }),
    ).rejects.toBeInstanceOf(DelayedError)
    expect(moveToDelayed).toHaveBeenCalledTimes(1)
    expect(runTurn).not.toHaveBeenCalled()
    expect(scans).toBe(1)
    expect(posts).toBe(1)

    clock = +firstRetry
    await expect(run(delivery)).rejects.toBeInstanceOf(TurnRequeueDeferredError)
    expect(posts).toBe(2)
    expect(await messages()).toHaveLength(0)

    // The original POST becomes visible only after the retry's preflight scan and POST.
    const late = delayed!
    const marker = late.body.split('\n')[0]

    comments.unshift(
      { ...late, created_at: new Date(clock + 1).toISOString() },
      { ...late, id: 3, user: { login: 'other[bot]', type: 'Bot' } },
      { ...late, id: 4, user: { login: 'mexerica[bot]', type: 'User' } },
      { ...late, id: 5, body: `Quoted in a reply\n${marker}` },
      { ...late, id: 6, body: '<!-- mexerica-bot-dispatch:another-review -->' },
    )
    clock = +(await row())!.commentRetryAt!
    expect(await run(delivery)).toBe('reviewed')
    expect(await run(delivery)).toBe('reviewed')
    expect(deleted).toEqual([1])
    expect(comments.map(({ id }) => id)).toEqual([3, 4, 5, 6, 2])
    expect(comments.at(-1)?.body).toContain('Review completed without waking the computer')
    expect(comments.at(-1)?.body).toContain(`/open/teams/${job.teamId}/agent/${job.sessionId})`)
    expect(deps.complete).toHaveBeenCalledTimes(1)
    expect((await messages()).map(({ role, messageId }) => [role, messageId])).toEqual([
      ['user', job.messageId],
      ['assistant', `${job.messageId}-review`],
    ])
  })

  test('retries the paid delivery when the Box connects after GitHub and before chat', async () => {
    const { job, deps, row, messages, comments } = await fixture()
    const runTurn = mock(async () => 'end_turn')
    const moveToDelayed = mock(async () => {})
    const execute = (findComment: typeof findGithubConfirmationComment) =>
      executeBotDispatchTurn({ data: job, moveToDelayed }, 'worker', {
        ...workerDeps(job),
        beforeMachine: (conversation, jobData, { revalidate }) =>
          beforeMachine(conversation, jobData, { ...deps, revalidate, findComment }),
        runTurn,
      })

    await expect(
      execute(async () => {
        if (comments.length)
          throw new BotDispatchTransientError('GitHub POST succeeded before crash')

        return undefined
      }),
    ).rejects.toBeInstanceOf(BotDispatchTransientError)
    expect(await row()).toMatchObject({ state: 'answered', commentPosted: true })
    expect(comments).toHaveLength(1)
    expect(await messages()).toHaveLength(0)

    const presence = runtimePresenceStore()
    const conn = 'sleep-review-reconnected'

    await presence.claim(ownerId, deviceId, conn, { conn, seenAt: Date.now() })
    try {
      await boxConnected(deviceId)
      expect(await sleepingBox(`local_${ownerId}_${deviceId}`)).toBeNull()
      expect(await execute(deps.findComment)).toMatchObject({ executed: true })
      expect(await execute(deps.findComment)).toMatchObject({ executed: true })
      expect(await row()).toMatchObject({ state: 'done' })
      expect(await messages()).toHaveLength(2)
      expect(comments).toHaveLength(1)
      expect(deps.complete).toHaveBeenCalledTimes(1)
      expect(deps.wake).not.toHaveBeenCalled()
      expect(runTurn).not.toHaveBeenCalled()
      expect(moveToDelayed).not.toHaveBeenCalled()
    } finally {
      await presence.clear(ownerId, deviceId, conn)
    }
  })

  const requestDeletion = (dueAt: Date) =>
    deletionRequests().insertOne({
      _id: ownerId,
      email: '',
      requestedAt: new Date(+dueAt - 30 * 86_400_000),
      status: 'requested',
      dueAt,
    })

  test('does not recreate an erased review while the overdue account still exists', async () => {
    const { job, deps, run, row } = await fixture()

    await insertReview({
      _id: job.messageId,
      teamId: job.teamId,
      ownerId,
      botId: job.botSessionId,
      sessionId: job.sessionId,
      resourceKey: job.resourceKey,
      deviceId,
      at: new Date(),
      state: 'asking',
    })
    expect(await row()).toMatchObject({ state: 'asking' })
    await requestDeletion(new Date(Date.now() - 1))
    try {
      const reviewData = BOT_DISPATCH_TEAM_DATA.find(
        ({ collection }) => collection === 'mexerica_sleep_reviews',
      )

      await reviewData?.eraseAccount?.(ownerId)
      expect(await row()).toBeNull()
      const account = await users().findOne({ _id: owner })

      expect(account).not.toBeNull()
      expect(account).not.toHaveProperty('deletedAt')

      expect(await run()).toBe('denied')
      expect(await row()).toBeNull()
      expect(deps.complete).not.toHaveBeenCalled()
    } finally {
      await deletionRequests().deleteOne({ _id: ownerId })
    }
  })

  test.each([
    ['overdue', -1000],
    ['pending', 60_000],
  ] as const)(
    'does not call AI if account deletion is %s after the diff lookup',
    async (_state, dueOffset) => {
      const { deps, run, row } = await fixture()

      try {
        const result = await run({
          read: async () => {
            expect(await row()).toMatchObject({ state: 'asking' })
            await requestDeletion(new Date(Date.now() + dueOffset))

            return deps.read()
          },
        })

        expect(result).toBe('denied')
        expect(await row()).toMatchObject({ state: 'discarded' })
        expect(deps.complete).not.toHaveBeenCalled()
      } finally {
        await deletionRequests().deleteOne({ _id: ownerId })
      }
    },
  )

  for (const parent of ['team', 'account', 'Bot'] as const) {
    for (const when of ['Box lookup', 'diff lookup'] as const) {
      test(`does not charge after the ${parent} is removed during ${when}`, async () => {
        const { job, conversation, deps, run, row } = await fixture()
        const remove = async () => {
          const at = new Date()

          if (parent === 'team') await teams().updateOne({ _id: team }, { $set: { deletedAt: at } })
          if (parent === 'account')
            await users().updateOne({ _id: owner }, { $set: { deletedAt: at } })
          if (parent === 'Bot')
            await agentConversations().updateOne(
              { sessionId: job.botSessionId },
              { $set: { archivedAt: at } },
            )
          if (when === 'Box lookup') await sleepReviews().deleteMany({ teamId: job.teamId })
        }

        try {
          const outcome =
            when === 'Box lookup'
              ? await run({
                  asleep: async () => {
                    const box = await sleepingBox(conversation.runtimeId)

                    await remove()

                    return box
                  },
                })
              : await run({
                  read: async () => {
                    expect(await row()).toMatchObject({ state: 'asking' })
                    await remove()

                    return deps.read()
                  },
                })

          expect(outcome).toBe('denied')
          if (when === 'Box lookup') expect(await row()).toBeNull()
          else expect(await row()).toMatchObject({ state: 'discarded' })
          expect(deps.complete).not.toHaveBeenCalled()
          expect(deps.postComment).not.toHaveBeenCalled()
          expect(deps.wake).not.toHaveBeenCalled()
        } finally {
          await teams().updateOne({ _id: team }, { $unset: { deletedAt: '' } })
          await users().updateOne({ _id: owner }, { $unset: { deletedAt: '' } })
        }
      })
    }
  }
})
