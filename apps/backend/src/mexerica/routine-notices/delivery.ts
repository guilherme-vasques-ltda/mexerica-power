import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { consumeQuota } from '@/lib/download-handoff-rate-limit'
import { EmailRateLimitError, escapeHtml, sendEmail } from '@/lib/email'
import { logEvent } from '@/lib/observability'

import { pushTemplate } from '../push-copy'
import { silencedUntilOf } from '../silence/store'

import { routineEmailAvailable } from './availability'
import { conversationPageUrl } from './landing'
import { privateRoutineDestination, currentRoutineAddress } from './preference'
import { routineNotices } from './store'

import type { RoutineNotice } from './store'

const DAY_MS = 86_400_000
const SHORT_MS = 120_000
const UNANSWERED_MS = 300_000

/** Every routine of one person together, so nobody uses up the sending that sign-in codes need. */
export const DAILY_NOTICES = 20

async function deliverable(row: RoutineNotice) {
  const trigger = await agentTriggers().findOne({
    _id: new ObjectId(row.triggerId),
    teamId: row.teamId,
    userId: row.userId,
    targetSessionId: row.sessionId,
    enabled: true,
    'completionEmail.revision': row.revision,
  })
  const consent = trigger?.completionEmail

  if (!trigger || !consent || (trigger.expiresAt && trigger.expiresAt <= new Date())) return null
  const [address, session] = await Promise.all([
    currentRoutineAddress(row.userId),
    privateRoutineDestination(row, trigger),
  ])

  return session && address?.key === consent.destinationKey ? address : null
}

function safeNotice(
  row: RoutineNotice,
  destination: NonNullable<Awaited<ReturnType<typeof deliverable>>>,
) {
  const { email, language } = destination
  const url = conversationPageUrl(row.teamId, row.sessionId)
  const subject = pushTemplate(language, 'routineReadyTitle')
  const caption = pushTemplate(language, 'routineReadyLink')

  return {
    to: email,
    subject,
    html: `<p>${escapeHtml(subject)}</p><p><a href="${escapeHtml(url)}">${escapeHtml(caption)}</a></p>`,
    text: `${subject}\n\n${caption}\n${url}`,
    idempotencyKey: `routine-completion-${row._id}`,
  }
}

const withinDailyLimit = (userId: string) =>
  consumeQuota({
    key: `mexerica:routine-notices:${userId}`,
    limit: DAILY_NOTICES,
    windowSeconds: DAY_MS / 1000,
  })

/** False when there is nothing more to send for now: an empty queue, or a provider asking to wait. */
export async function deliverNextRoutineNotice(now = new Date()): Promise<boolean> {
  const row = await routineNotices().findOneAndUpdate(
    { state: 'queued', dueAt: { $lte: now } },
    { $set: { state: 'sending', dueAt: now } },
    { sort: { dueAt: 1 }, returnDocument: 'after' },
  )

  if (!row) return false
  const set = (state: RoutineNotice['state'], dueAt = now) =>
    routineNotices().updateOne(
      { _id: row._id, state: 'sending', dueAt: now },
      { $set: { state, dueAt } },
    )

  try {
    if (now.getTime() - row.createdAt.getTime() >= DAY_MS) {
      await set('cancelled')

      return true
    }
    if (!routineEmailAvailable()) {
      await set('failed')

      return true
    }
    const quiet = await silencedUntilOf(row.userId, now)

    if (quiet) {
      await set('queued', quiet === 'manual' ? new Date(now.getTime() + SHORT_MS) : new Date(quiet))

      return true
    }
    const destination = await deliverable(row)
    const currentTrigger = await agentTriggers().findOne(
      { _id: new ObjectId(row.triggerId), 'completionEmail.revision': row.revision, enabled: true },
      { projection: { _id: 1 } },
    )

    if (!destination || !currentTrigger) {
      await set('cancelled')

      return true
    }
    if (!row.counted) {
      const quota = await withinDailyLimit(row.userId)

      if (quota === 'unavailable') {
        await set('queued', new Date(now.getTime() + SHORT_MS))

        return true
      }
      if (quota === 'limited') {
        await set('limited')
        await routineNotices().updateMany(
          {
            userId: row.userId,
            state: 'queued',
            dueAt: { $lte: now },
            counted: { $exists: false },
          },
          { $set: { state: 'limited' } },
        )

        return true
      }
      await routineNotices().updateOne({ _id: row._id }, { $set: { counted: true } })
    }
    await sendEmail(safeNotice(row, destination))
    await set('sent')
  } catch (error) {
    // The provider said it did not take this one, and would refuse the next ones too.
    if (error instanceof EmailRateLimitError) {
      await set('queued', new Date(now.getTime() + SHORT_MS))

      return false
    }
    // A provider timeout may mean it accepted the message. Leave a visible status and do not resend.
    await set('failed')
    logEvent('warn', 'routine_notice.delivery_failed', { result: 'failed' })
  }

  return true
}

export async function drainRoutineNotices(now = new Date()) {
  await routineNotices().updateMany(
    { state: 'sending', dueAt: { $lt: new Date(now.getTime() - UNANSWERED_MS) } },
    { $set: { state: 'failed' } },
  )
  for (let i = 0; i < 20; i++) {
    if (!(await deliverNextRoutineNotice())) return
  }
}
