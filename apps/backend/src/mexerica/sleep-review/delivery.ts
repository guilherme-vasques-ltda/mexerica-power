import { createHash } from 'node:crypto'

import { reportUndelivered } from '@/lib/agent/conversation-turn'
import { agentMessages, appendConversationMessages, bumpConversationActivity } from '@/lib/agent/db'
import { systemSender } from '@/lib/agent/message-metadata'
import { logEvent } from '@/lib/observability'
import { TurnRequeueDeferredError } from '@/mexerica/bot-dispatch/deferred-requeue'
import {
  findGithubConfirmationComment,
  GITHUB_COMMENT_POST_TIMEOUT_MS,
  postGithubConfirmationComment,
} from '@/mexerica/bot-dispatch/github-api'
import { BotDispatchTransientError } from '@/mexerica/bot-dispatch/idempotency'
import { formatConfirmationMarker } from '@/mexerica/bot-dispatch/parser'
import { ERROR_COPY } from '@/mexerica/error-copy'
import { accountLanguage, pushTemplate } from '@/mexerica/push-copy'
import { conversationPageUrl } from '@/mexerica/routine-notices/landing'

import { discardSleepReview, sleepReviews } from './store'

import type { SleepReview } from './store'
import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { BotDispatchTurnJob } from '@/lib/agent/thread-queue'

export function pullTarget(conversation: AgentConversation, job: BotDispatchTurnJob) {
  const { externalActor, resourceScope } = job

  if (externalActor.provider !== 'github') return null
  const linked = conversation.linkedResources?.find(
    (link) =>
      link.key === resourceScope.key &&
      link.provider === 'github' &&
      link.integrationId === resourceScope.integrationId,
  )

  if (
    !linked?.number ||
    linked.kind === 'issue' ||
    linked.state !== 'open' ||
    !linked.repository ||
    !/^[\w.-]+\/[\w.-]+$/u.test(linked.repository) ||
    linked.repository.toLowerCase() !== externalActor.repository.toLowerCase()
  )
    return null

  return {
    number: linked.number,
    repository: linked.repository,
    installationId: externalActor.installationId,
  }
}

export type PullTarget = NonNullable<ReturnType<typeof pullTarget>>

export async function hasOtherHistory({ sessionId, userId }: AgentConversation) {
  const prior = await sleepReviews()
    .find({ sessionId, state: 'done' }, { projection: { _id: 1 } })
    .toArray()
  const userIds = prior.map((row) => row._id)

  return Boolean(
    await agentMessages().findOne(
      {
        sessionId,
        userId,
        $nor: [
          { role: 'user', messageId: { $in: userIds } },
          { role: 'assistant', messageId: { $in: userIds.map(reviewId) } },
        ],
      },
      { projection: { _id: 1 } },
    ),
  )
}

const reviewId = (id: string) => `${id}-review`
const textParts = (text: string) => [{ type: 'text', text }]

type DeliveryDeps = {
  revalidate: () => Promise<boolean>
  findComment: typeof findGithubConfirmationComment
  postComment: typeof postGithubConfirmationComment
  now: () => Date
}

const COMMENT_SETTLE_MS = GITHUB_COMMENT_POST_TIMEOUT_MS + 5_000

async function saveCommentAttempt(row: SleepReview, commentRetryAt: Date, commentPosted?: true) {
  const result = await sleepReviews().updateOne(
    { _id: row._id, state: 'answered' },
    { $set: { commentRetryAt, ...(commentPosted ? { commentPosted } : {}) } },
  )

  if (!result.matchedCount) throw new BotDispatchTransientError('Review is no longer pending')
}

function waitForComment(retryDelayMs: number): never {
  throw new TurnRequeueDeferredError(new Error('Waiting for GitHub review comments'), retryDelayMs)
}

async function deliverComment(
  row: SleepReview,
  target: PullTarget,
  body: string,
  deps: DeliveryDeps,
) {
  const { installationId, repository, number } = target
  const remaining = row.commentRetryAt && +row.commentRetryAt - +deps.now()

  if (remaining && remaining > 0) waitForComment(remaining)
  const tag = createHash('sha256').update(row._id).digest('hex').slice(0, 25)
  const marker = formatConfirmationMarker(`review-${tag}`)
  const reconcile = () =>
    deps.findComment(installationId, repository, number, marker, {
      since: row.at,
      removeDuplicates: true,
    })

  if (await reconcile()) return
  if (row.commentPosted) throw new BotDispatchTransientError('Posted review comment is not visible')
  const label = pushTemplate(await accountLanguage(row.ownerId), 'routineReadyLink')
  const link = conversationPageUrl(row.teamId, row.sessionId)

  // Reserve time for token refresh, the POST and its settlement if the worker exits mid-request.
  await saveCommentAttempt(
    row,
    new Date(+deps.now() + 2 * GITHUB_COMMENT_POST_TIMEOUT_MS + COMMENT_SETTLE_MS),
  )
  try {
    const posted = await deps.postComment(
      installationId,
      repository,
      number,
      `${marker}\n${body}\n\n[${label}](${link})`,
    )

    if (!posted) throw new BotDispatchTransientError('GitHub did not confirm the review comment')
  } catch (error) {
    await saveCommentAttempt(row, new Date(+deps.now() + COMMENT_SETTLE_MS))
    throw error
  }
  // After a replacement POST, let the first request surface before the final cleanup.
  const delay = row.commentRetryAt ? COMMENT_SETTLE_MS : 0

  await saveCommentAttempt(row, new Date(+deps.now() + delay), true)
  if (delay) waitForComment(delay)
  if (!(await reconcile()))
    throw new BotDispatchTransientError('Posted review comment is not visible')
}

export async function publishReview(
  row: SleepReview,
  job: BotDispatchTurnJob,
  target: PullTarget,
  deps: DeliveryDeps,
): Promise<'reviewed' | 'denied'> {
  const body = row.body

  if (!body || !(await deps.revalidate())) {
    await discardSleepReview(row._id)

    return 'denied'
  }
  await deliverComment(row, target, body, deps)

  const appended = await appendConversationMessages({
    sessionId: row.sessionId,
    userId: row.ownerId,
    teamId: row.teamId,
    locale: job.locale,
    requireConversation: { teamId: row.teamId, archivedAt: { $exists: false } },
    beforeAppend: async (session) => {
      const done = await sleepReviews().updateOne(
        { _id: row._id, state: 'answered' },
        { $set: { state: 'done' }, $unset: { body: '', commentRetryAt: '', commentPosted: '' } },
        { session },
      )

      if (!done.matchedCount) throw new BotDispatchTransientError('Review is no longer pending')
    },
    messages: [
      {
        id: row._id,
        role: 'user',
        metadata: systemSender('mexerica-webhook:github', job.senderName),
        parts: textParts(job.promptText),
      },
      { id: reviewId(row._id), role: 'assistant', parts: textParts(body) },
    ],
  })

  if (!appended) {
    await discardSleepReview(row._id)

    return 'denied'
  }
  logEvent('info', 'mexerica.sleep_review.done', { team_id: row.teamId, device_id: row.deviceId })
  await bumpConversationActivity(row.sessionId, row.ownerId)

  return 'reviewed'
}

export async function reportBoxRefusal(
  data: { userId: string; teamId: string; targetSessionId: string; locale: string },
  pending: PendingUserMessage,
) {
  const notice = ERROR_COPY.runtime_offline![await accountLanguage(data.userId)]

  await reportUndelivered(data, [pending], notice)
  // Resource dispatches have no chat envelope, which the normal send notice requires.
  await appendConversationMessages({
    sessionId: data.targetSessionId,
    userId: data.userId,
    teamId: data.teamId,
    locale: data.locale,
    requireConversation: { teamId: data.teamId, archivedAt: { $exists: false } },
    messages: [
      {
        id: pending.id,
        role: 'user',
        metadata: pending.metadata,
        parts: textParts(pending.renderedText),
      },
      {
        id: `${pending.id}-undelivered`,
        role: 'user',
        metadata: systemSender('nuphos', 'Mexerica'),
        parts: textParts(notice),
      },
    ],
  })
}
