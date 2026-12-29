import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { escapeHtml, sendEmail } from '@/lib/email'
import { logEvent } from '@/lib/observability'

import { appLink } from '../app-link'
import { pushTemplate } from '../push-copy'
import { silencedUntilOf } from '../silence/store'

import { routineEmailAvailable } from './availability'
import { privateRoutineDestination, currentRoutineAddress } from './preference'
import { routineNotices } from './store'

import type { RoutineNotice } from './store'

const DAY_MS = 86_400_000
const SHORT_MS = 120_000
const UNANSWERED_MS = 300_000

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

export type RoutineDeliveryDeps = {
  allowed: typeof deliverable
  configured: typeof routineEmailAvailable
  silence: typeof silencedUntilOf
  send: typeof sendEmail
}

const live: RoutineDeliveryDeps = {
  allowed: deliverable,
  configured: routineEmailAvailable,
  silence: silencedUntilOf,
  send: sendEmail,
}

function safeNotice(
  row: RoutineNotice,
  destination: NonNullable<Awaited<ReturnType<typeof deliverable>>>,
) {
  const { email, language } = destination
  const path = encodeURIComponent(`/teams/${row.teamId}/agent/${row.sessionId}`)
  const url = `${appLink('open')}?path=${path}`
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

export async function deliverNextRoutineNotice(now = new Date(), deps = live): Promise<boolean> {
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
    if (!deps.configured()) {
      await set('failed')

      return true
    }
    const quiet = await deps.silence(row.userId, now)

    if (quiet) {
      await set('queued', quiet === 'manual' ? new Date(now.getTime() + SHORT_MS) : new Date(quiet))

      return true
    }
    const destination = await deps.allowed(row)
    const currentTrigger = await agentTriggers().findOne(
      { _id: new ObjectId(row.triggerId), 'completionEmail.revision': row.revision, enabled: true },
      { projection: { _id: 1 } },
    )

    if (!destination || !currentTrigger) {
      await set('cancelled')

      return true
    }
    await deps.send(safeNotice(row, destination))
    await set('sent')
  } catch {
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
    if (!(await deliverNextRoutineNotice(now))) return
  }
}
