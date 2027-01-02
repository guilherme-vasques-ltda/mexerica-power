import { config } from '@/config'
import { wakeOfflineBox } from '@/lib/agent/devices/box-wake'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import {
  completeViaMexericaAi,
  GatewayUnusableError,
  raceDeadline,
} from '@/mexerica/berga/autopilot-gateway'
import {
  findGithubConfirmationComment,
  postGithubConfirmationComment,
} from '@/mexerica/bot-dispatch/github-api'
import { BotDispatchTransientError } from '@/mexerica/bot-dispatch/idempotency'
import { accountLanguage } from '@/mexerica/push-copy'

import { sleepingBox } from './asleep'
import { hasOtherHistory, publishReview, pullTarget } from './delivery'
import { parseReview, renderReview, reviewPrompt, REVIEW_SYSTEM } from './prompt'
import { readPull } from './pull'
import { canAskForReview, discardSleepReview, insertReview, sleepReviews } from './store'

import type { PullTarget } from './delivery'
import type { SleepReview, WakeReason } from './store'
import type { AgentConversation } from '@/lib/agent/db'
import type { BotDispatchTurnJob } from '@/lib/agent/thread-queue'

const WAKE_TIMEOUT_MS = 15 * 60_000
const REVIEW_TIMEOUT_MS = 90_000

const defaults = {
  asleep: sleepingBox,
  enabled: () => config.mexericaSleepReview.enabled,
  read: readPull,
  complete: completeViaMexericaAi,
  findComment: findGithubConfirmationComment,
  postComment: postGithubConfirmationComment,
  wake: wakeOfflineBox,
  now: () => new Date(),
}

type ReviewDeps = typeof defaults & { revalidate: () => Promise<boolean> }
type Outcome = 'reviewed' | 'go' | 'refused' | 'denied'

async function wakeBox(row: SleepReview, runtimeId: string | undefined, deps: ReviewDeps) {
  if (+deps.now() - +row.at >= WAKE_TIMEOUT_MS) return 'refused'

  try {
    await deps.wake(runtimeId, deps.revalidate)
  } catch (error) {
    if (error instanceof AppError && ['box_vcpu_limit', 'box_unavailable'].includes(error.code))
      return 'refused'
    throw error
  }

  return 'go'
}

async function fallBack(
  row: SleepReview,
  reason: WakeReason,
  conversation: AgentConversation,
  deps: ReviewDeps,
): Promise<Outcome> {
  const woke = await sleepReviews().findOneAndUpdate(
    { _id: row._id, state: 'asking' },
    { $set: { state: 'woke', reason }, $unset: { savedUntil: '' } },
    { returnDocument: 'after' },
  )

  if (!woke) throw new BotDispatchTransientError('Review changed before Box fallback')
  logEvent('info', 'mexerica.sleep_review.woke', {
    team_id: row.teamId,
    device_id: row.deviceId,
    reason,
  })

  return wakeBox(woke, conversation.runtimeId, deps)
}

async function askForReview(
  row: SleepReview,
  conversation: AgentConversation,
  job: BotDispatchTurnJob,
  target: PullTarget,
  deps: ReviewDeps,
): Promise<Outcome> {
  const { installationId, repository, number } = target
  const signal = AbortSignal.timeout(REVIEW_TIMEOUT_MS)
  const pull = await deps.read(installationId, repository, number, signal).catch(async (error) => {
    // No provider call has happened, so a GitHub read error may retry safely.
    await sleepReviews().deleteOne({ _id: row._id, state: 'asking' })
    throw error
  })

  if (pull.kind !== 'diff') return fallBack(row, pull.kind, conversation, deps)
  const language = await accountLanguage(job.userId)
  const prompt = await reviewPrompt(job.promptText, pull.diff, language)

  if (!(await canAskForReview(row))) {
    await discardSleepReview(row._id)

    return 'denied'
  }
  const received = await raceDeadline(
    () =>
      deps.complete({ userId: job.userId, teamId: job.teamId }, REVIEW_SYSTEM, prompt, signal, {
        strict: true,
        maxTokens: 4000,
        zeroRetention: true,
        retry: { delaysMs: [] },
      }),
    REVIEW_TIMEOUT_MS,
  ).catch((error: unknown) => (error instanceof GatewayUnusableError ? undefined : null))

  if (received === null) return fallBack(row, 'no_ai', conversation, deps)
  const answer = received ? parseReview(received, pull.diff) : null

  if (!answer) return fallBack(row, 'bad_answer', conversation, deps)
  if (answer.kind === 'machine') return fallBack(row, answer.reason, conversation, deps)
  const body = await renderReview(answer, pull.diff, language)

  if (Buffer.byteLength(body) > 60_000) return fallBack(row, 'too_large', conversation, deps)
  const saved = await sleepReviews().findOneAndUpdate(
    { _id: row._id, state: 'asking' },
    { $set: { state: 'answered', body, headSha: pull.diff.headSha } },
    { returnDocument: 'after' },
  )

  if (!saved) throw new BotDispatchTransientError('Review changed before its answer was saved')

  return publishReview(saved, job, target, deps)
}

async function resumeReview(
  row: SleepReview,
  target: PullTarget | null,
  conversation: AgentConversation,
  job: BotDispatchTurnJob,
  deps: ReviewDeps,
): Promise<Outcome> {
  switch (row.state) {
    case 'done':
      return 'reviewed'
    case 'discarded':
      return 'denied'
    case 'answered':
      if (target) return publishReview(row, job, target, deps)
      await discardSleepReview(row._id)

      return 'denied'
    case 'asking':
      return fallBack(row, 'interrupted', conversation, deps)
    case 'woke':
      return wakeBox(row, conversation.runtimeId, deps)
  }
}

function reviewRow(
  job: BotDispatchTurnJob,
  box: NonNullable<Awaited<ReturnType<typeof sleepingBox>>>,
  at: Date,
): SleepReview {
  const { device, pauseAfterMs } = box

  return {
    _id: job.messageId,
    teamId: job.teamId,
    ownerId: job.userId,
    botId: job.botSessionId,
    sessionId: job.sessionId,
    deviceId: device.deviceId,
    resourceKey: job.resourceKey,
    at,
    state: 'asking',
    ...(device.box?.vcpus === undefined ? {} : { vcpus: device.box.vcpus }),
    ...(pauseAfterMs === null ? {} : { savedUntil: new Date(+at + pauseAfterMs) }),
  }
}

/** The dispatch worker already holds the exclusive run claim for this conversation. */
export async function beforeMachine(
  conversation: AgentConversation,
  job: BotDispatchTurnJob,
  overrides: Pick<ReviewDeps, 'revalidate'> & Partial<ReviewDeps>,
): Promise<Outcome> {
  const deps = { ...defaults, ...overrides }
  const target = pullTarget(conversation, job)
  const box = await deps.asleep(conversation.runtimeId)

  if (!box && job.provider !== 'github') return 'go'
  const prior = await sleepReviews().findOne({ _id: job.messageId })

  if (prior?.state === 'answered' || prior?.state === 'done' || prior?.state === 'discarded')
    return resumeReview(prior, target, conversation, job, deps)
  if (!box) {
    if (prior?.state === 'asking') await discardSleepReview(prior._id)

    return 'go'
  }
  if (prior) return resumeReview(prior, target, conversation, job, deps)

  const row = reviewRow(job, box, deps.now())

  const claim = await insertReview(row)

  if (claim === 'denied') return 'denied'
  if (claim === 'conflict') throw new BotDispatchTransientError('Review is already claimed')
  if (!deps.enabled()) return fallBack(row, 'off', conversation, deps)
  if (!target) return fallBack(row, 'not_pull', conversation, deps)
  if (await hasOtherHistory(conversation)) return fallBack(row, 'history', conversation, deps)
  // A Box that connected while we checked eligibility can take the normal turn.
  if (!(await deps.asleep(conversation.runtimeId))) {
    await sleepReviews().deleteOne({ _id: row._id, state: 'asking' })

    return 'go'
  }

  return askForReview(row, conversation, job, target, deps)
}
