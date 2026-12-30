import { hasPendingUserMessages } from '@/lib/agent/pending-messages'
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { logError } from '@/lib/observability'
import { messageStored } from '@/mexerica/chat-receipts/store'
import { computerWaitBarrier } from '@/mexerica/computer-wait/barrier'
import { pauseGate } from '@/mexerica/turn-pause/admission'

import { quotaScheduleConversation } from './conversation'
import { readScheduleQuota, renewedQuotaWindow, sameQuotaBinding } from './quota'
import {
  checkQuotaLater,
  claimQuotaSchedule,
  ensureQuotaScheduleIndexes,
  markQuotaDispatching,
  quotaSchedules,
  settleQuotaSchedule,
} from './store'

import type { Schedule } from './store'
import type { AgentConversation } from '@/lib/agent/db/shared'

export type ScheduledSend = {
  authorize: (runtimeId: string | undefined) => Promise<boolean>
  accepted: () => Promise<void>
  ended: () => Promise<void>
}

type Launch = (
  conversation: AgentConversation,
  schedule: Schedule,
  release: () => void,
  send: ScheduledSend,
) => Promise<void>

const live = {
  clock: () => new Date(),
  getConversation: quotaScheduleConversation,
  readQuota: readScheduleQuota,
  stored: messageStored,
  claimSession: claimAgentRunForSession,
  ordinaryWaiting: async ({ actorUserId, sessionId }: Schedule) =>
    (await hasPendingUserMessages(actorUserId, sessionId)) ||
    (await computerWaitBarrier(actorUserId, sessionId)) ||
    Boolean(await pauseGate(sessionId)),
}

type Deps = typeof live
type ScheduleDecision = { state: 'failed' | 'waiting' | 'ready'; resetAt?: Date }

export function scheduleDecision(
  schedule: Pick<Schedule, 'binding' | 'window' | 'resetAt' | 'deadline'>,
  conversationRuntime: string | undefined,
  quota: Awaited<ReturnType<typeof readScheduleQuota>>,
  now: Date,
): ScheduleDecision {
  if (
    conversationRuntime !== schedule.binding.runtime ||
    (quota && !sameQuotaBinding(schedule.binding, quota)) ||
    now >= schedule.deadline
  )
    return { state: 'failed' }
  if (!quota?.reset || quota.observedAt < schedule.resetAt || now < schedule.resetAt)
    return { state: 'waiting' }
  const window = quota.windows.find((entry) => entry.id === schedule.window.id)
  const renewed = window && renewedQuotaWindow(window, schedule.window, schedule.resetAt)

  if (quota.reset === 'ready' && renewed) return { state: 'ready' }
  const corrected = window?.resetsAt ? new Date(window.resetsAt) : undefined
  const resetAt =
    quota.reset instanceof Date ? quota.reset : corrected && corrected > now ? corrected : undefined

  if (resetAt && resetAt >= schedule.deadline) return { state: 'failed' }

  return { state: 'waiting', resetAt }
}

async function read(schedule: Schedule, deps: Deps) {
  const now = deps.clock()
  const conversation = await deps.getConversation(schedule)
  const quota = conversation && (await deps.readQuota(schedule.teamId, conversation, now))

  return {
    conversation,
    decision: scheduleDecision(schedule, conversation?.runtimeId, quota, now),
    now,
  }
}

async function endAttempt(schedule: Schedule, deps: Deps, accepted: boolean) {
  const current = await quotaSchedules().findOne({ _id: schedule._id, attempt: schedule.attempt })

  if (current?.status === 'dispatching') {
    await settleQuotaSchedule(
      current,
      accepted || (await deps.stored(current)) ? 'sent' : 'uncertain',
    )
  } else if (current?.status === 'uncertain' && accepted) {
    await settleQuotaSchedule(current, 'sent')
  } else if (current?.status === 'starting') {
    const { decision, now } = await read(current, deps)

    if (decision.state === 'failed') await settleQuotaSchedule(current, 'failed')
    else await checkQuotaLater(current, now, decision.resetAt)
  }
}

export async function tryQuotaSchedule(schedule: Schedule, launch: Launch, deps: Deps = live) {
  if (schedule.checkAt > deps.clock()) return
  if (schedule.status === 'dispatching') {
    await settleQuotaSchedule(schedule, (await deps.stored(schedule)) ? 'sent' : 'uncertain')

    return
  }
  if (await deps.stored(schedule)) {
    await settleQuotaSchedule(schedule, 'sent')

    return
  }
  const { conversation, decision, now } = await read(schedule, deps)

  if (!conversation || decision.state === 'failed') {
    await settleQuotaSchedule(schedule, 'failed')

    return
  }
  if (decision.state !== 'ready' || (await deps.ordinaryWaiting(schedule))) {
    await checkQuotaLater(schedule, now, decision.resetAt)

    return
  }
  const release = await deps.claimSession(schedule.actorUserId, schedule.sessionId)

  if (!release) {
    await checkQuotaLater(schedule, now)

    return
  }
  let launched = false

  try {
    if (await deps.ordinaryWaiting(schedule)) {
      await checkQuotaLater(schedule, now)

      return
    }
    const attempt = await claimQuotaSchedule(schedule, deps.clock())

    if (!attempt) return
    try {
      await launch(conversation, attempt, release, {
        authorize: async (runtimeId) => {
          const current = await read(attempt, deps)

          return (
            runtimeId === attempt.binding.runtime &&
            current.decision.state === 'ready' &&
            !(await deps.ordinaryWaiting(attempt)) &&
            (!release.verify || (await release.verify())) &&
            (await markQuotaDispatching(attempt, deps.clock()))
          )
        },
        accepted: () => endAttempt(attempt, deps, true),
        ended: () => endAttempt(attempt, deps, false),
      })
      launched = true
    } catch (error) {
      await endAttempt(attempt, deps, false)
      throw error
    }
  } finally {
    if (!launched) release()
  }
}

export function startQuotaScheduleWorker(launch: Launch) {
  let working: Promise<void> | undefined
  let stopped = false
  const scan = async () => {
    await ensureQuotaScheduleIndexes()
    const due = await quotaSchedules()
      .find({
        status: { $in: ['waiting', 'starting', 'dispatching'] },
        checkAt: { $lte: new Date() },
      })
      .sort({ checkAt: 1 })
      .limit(20)
      .toArray()

    for (const schedule of due) {
      if (stopped) return
      await tryQuotaSchedule(schedule, launch).catch((error: unknown) =>
        logError('agent.quota_schedule.attempt_failed', error),
      )
    }
  }
  const tick = () => {
    if (working) return
    working = scan()
      .catch((error: unknown) => logError('agent.quota_schedule.scan_failed', error))
      .finally(() => {
        working = undefined
      })
  }
  const timer = setInterval(tick, 15_000)

  tick()

  return async () => {
    stopped = true
    clearInterval(timer)
    await working
  }
}
