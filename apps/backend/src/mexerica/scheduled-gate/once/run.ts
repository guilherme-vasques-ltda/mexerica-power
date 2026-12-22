// One-time checks (MEP-1554): what happens when the reminder of a check is due. The reminders' sweep
// hands it over here; no AI turn is started. The record moves to `running` before anything is read,
// and nothing moves it back once a read may have started, so a check runs at most once: a run cut
// short is reported as unknown, never repeated.
import { config } from '@/config'
import { ownConversation, reminders } from '@/lib/agent/reminders'
import { PermanentFailure, pushOwner, writeOnce } from '@/lib/agent/reminder-transcript'
import { assertCanCreateTrigger } from '@/lib/agent/trigger-access'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'
import { BRAND_NAME } from '@/mexerica/brand'
import { accountLanguage } from '@/mexerica/push-copy'

import { evaluateScheduledGate } from '../evaluate'
import { liveOwnerReadsAlone } from '../reads/destination'

import { runReadsOnce } from './reads-once'
import { MAX_EXCERPT, MAX_LATE_MS, RETRY_MS, RUN_LEASE_MS } from './policy'
import { resultText } from './result-text'
import { CHECK_REMINDER_PREFIX } from './service'
import { scheduledChecks } from './store'

import type { GateEvaluationContext, GateEvaluationResult } from '../types'
import type { Reminder } from '@/lib/agent/reminders'
import type { Notify } from '@/lib/agent/reminder-transcript'
import type { CheckResult, CheckStatus, ScheduledCheck } from './store'

export type RunOverrides = Pick<
  GateEvaluationContext,
  'lookup' | 'request' | 'execGatesEnabled' | 'execCommandAllowlist' | 'reads' | 'readsGatesEnabled'
> & { enabled?: boolean }

/** Reasons that mean nothing was read yet: the only ones that let a check wait for another turn. */
const NOT_STARTED = new Set(['concurrency_limit', 'busy'])
/** The server or the owner no longer allows it; also nothing was read. */
const NOT_ALLOWED = new Set([
  'http_gates_disabled',
  'exec_gates_disabled',
  'reads_gates_disabled',
  'owner_consent_missing',
  'command_not_allowlisted',
  'destination_shared',
  'team_missing',
  'target_not_accessible',
  'area_disabled',
])

const settle = (reminder: Reminder, status: 'delivered' | 'cancelled') =>
  reminders().updateOne(
    { _id: reminder._id, status: 'pending' },
    { $set: { status, ...(status === 'delivered' ? { ackedAt: new Date() } : {}) } },
  )

const postpone = (reminder: Reminder, until: number) =>
  reminders().updateOne(
    { _id: reminder._id, status: 'pending' },
    { $set: { nextAttemptAt: new Date(until) } },
  )

/** Whether the owner may still have this check run, read now and never from when it was scheduled. */
async function stillAllowed(row: ScheduledCheck, enabled: boolean): Promise<boolean> {
  if (!enabled || row.consent?.approvedBy !== row.userId || row.consent.revokedAt) return false
  if (!(await ownConversation(row.userId, row.sessionId, row.teamId))) return false
  try {
    await assertCanCreateTrigger({ userId: row.userId, teamId: row.teamId })

    return true
  } catch (error) {
    if (error instanceof AppError) return false
    throw error
  }
}

const move = (
  row: ScheduledCheck,
  from: Partial<ScheduledCheck>,
  to: { status: CheckStatus; startedAt?: Date; result?: CheckResult },
) =>
  scheduledChecks().findOneAndUpdate(
    { _id: row._id, ...from },
    { $set: { ...to, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

function evaluate(row: ScheduledCheck, overrides: RunOverrides): Promise<GateEvaluationResult> {
  const { enabled: _enabled, ...rest } = overrides

  if (row.gate.kind === 'reads') return runReadsOnce(row, row.gate, rest)

  return evaluateScheduledGate(row.gate, {
    ownerUserId: row.userId,
    source: 'check',
    sourceId: row._id.toHexString(),
    httpGatesEnabled: config.mexericaScheduledChecks,
    excerptChars: MAX_EXCERPT,
    ...rest,
  })
}

/** Runs a scheduled check; null when it did not end now (cancelled meanwhile, or no free slot). */
async function execute(
  row: ScheduledCheck,
  reminder: Reminder,
  overrides: RunOverrides,
): Promise<ScheduledCheck | null> {
  if (Date.now() - row.dueAt.getTime() > MAX_LATE_MS)
    return move(row, { status: 'scheduled' }, { status: 'expired' })
  if (!(await stillAllowed(row, overrides.enabled ?? config.mexericaScheduledChecks)))
    return move(row, { status: 'scheduled' }, { status: 'refused' })
  const startedAt = new Date()
  const running = await move(row, { status: 'scheduled' }, { status: 'running', startedAt })

  if (!running) return null
  const held = { status: 'running' as const, startedAt }
  const { decision, reason, errored, statusCode, excerpt } = await evaluate(row, overrides)

  if (NOT_STARTED.has(reason)) {
    await move(row, held, { status: 'scheduled' })
    await postpone(reminder, Date.now() + RETRY_MS)

    return null
  }
  if (NOT_ALLOWED.has(reason)) return move(row, held, { status: 'refused' })

  return move(row, held, {
    status: 'done',
    result: {
      outcome: errored ? 'error' : decision === 'pass' ? 'match' : 'no_match',
      reason,
      ...(statusCode !== undefined ? { statusCode } : {}),
      ...(excerpt ? { excerpt } : {}),
    },
  })
}

/** Writes the result into the conversation once, tells the owner's devices, and closes the reminder. */
async function report(row: ScheduledCheck, reminder: Reminder, notify: Notify): Promise<void> {
  if (!row.noticedAt) {
    const alone = await liveOwnerReadsAlone(row.userId, row.teamId, row.sessionId)
    const text = resultText(row, await accountLanguage(row.userId), alone)

    try {
      await writeOnce(
        reminder,
        `scheduled-check-${row._id.toHexString()}`,
        text.message,
        BRAND_NAME,
      )
    } catch (error) {
      if (!(error instanceof PermanentFailure)) throw error
    }
    const first = await scheduledChecks().findOneAndUpdate(
      { _id: row._id, noticedAt: { $exists: false } },
      { $set: { noticedAt: new Date() }, $unset: { 'result.excerpt': '' } },
    )

    if (first) pushOwner(notify, reminder, text.title, text.outcome)
    logEvent('info', 'mexerica.scheduled_check.ended', {
      check_id: row._id.toHexString(),
      team_id: row.teamId,
      status: row.status,
      ...(row.result ? { reason: row.result.reason } : {}),
    })
  }
  await settle(reminder, 'delivered')
}

async function advance(reminder: Reminder, notify: Notify, overrides: RunOverrides) {
  const row = await scheduledChecks().findOne({
    reminderId: reminder._id.toHexString(),
    userId: reminder.userId,
  })

  if (!row || row.status === 'cancelled' || row.status === 'proposed') {
    await settle(reminder, 'cancelled')

    return
  }
  let ended: ScheduledCheck | null = row

  if (row.status === 'running') {
    const leaseEnd = (row.startedAt?.getTime() ?? 0) + RUN_LEASE_MS

    if (leaseEnd > Date.now()) {
      await postpone(reminder, leaseEnd)

      return
    }
    ended = await move(
      row,
      { status: 'running', startedAt: row.startedAt },
      { status: 'uncertain' },
    )
  } else if (row.status === 'scheduled') ended = await execute(row, reminder, overrides)
  if (ended) await report(ended, reminder, notify)
}

const inFlight = new Set<Promise<void>>()

/** Resolves once every check handed over so far has settled. */
export const checksSettled = () => Promise.all(inFlight)

/**
 * Takes a due reminder that carries a check. It runs beside the sweep, so a slow answer never holds
 * back other people's reminders. A failure leaves the reminder to be claimed again, and the record
 * says what is left to do.
 */
export function takeScheduledCheck(
  reminder: Reminder,
  notify: Notify,
  overrides: RunOverrides = {},
): boolean {
  if (!reminder.dedupeKey?.startsWith(CHECK_REMINDER_PREFIX)) return false
  const run = advance(reminder, notify, overrides)
    .catch((error: unknown) => {
      logError('mexerica.scheduled_check.attempt_failed', error, {
        reminder_id: reminder._id.toHexString(),
      })
    })
    .finally(() => inFlight.delete(run))

  inFlight.add(run)

  return true
}
