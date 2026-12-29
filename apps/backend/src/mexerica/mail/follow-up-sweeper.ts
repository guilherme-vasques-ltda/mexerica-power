import { getTeamMembership } from '@/lib/identity'
import { logError, logEvent } from '@/lib/observability'

import { mailAccounts, mailSealingReady } from './accounts'
import { followUpsEnabled } from './follow-up-guard'
import { inspectWatch } from './follow-up-inspect'
import { createGmailConnection } from './gmail-connection'
import { mailActive, mailEnabled, runMail } from './plugin'

import type { WatchContext } from './follow-up-guard'

const MINUTE = 60_000
const BATCH = 24
const CONCURRENCY = 4
const DRAIN_BUDGET = 20_000

type CheckCounts = { checks: number; failures: number; maxLagMs: number }

const counters = () => ({ checks: 0, failures: 0, maxLagMs: 0 })

export async function sweepFollowUps(
  connection: WatchContext['connection'],
  now = () => new Date(),
  after?: string,
  stats: CheckCounts = counters(),
  stopAt = Infinity,
) {
  if (!followUpsEnabled()) return
  const at = now()
  const available = {
    $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: at } }],
  }
  const rows = await mailAccounts()
    .find({
      ...(after ? { _id: { $gt: after } } : {}),
      provider: 'gmail',
      status: 'connected',
      'direct.secret': { $exists: true },
      'direct.access': 'read',
      followUps: {
        $elemMatch: {
          ...available,
          $and: [
            {
              $or: [
                { checkAt: { $lte: at } },
                { checkAt: { $exists: false }, nextAt: { $lte: at.toISOString() } },
              ],
            },
          ],
        },
      },
    })
    .sort({ _id: 1 })
    .limit(BATCH)
    .toArray()

  for (let index = 0; index < rows.length; index += CONCURRENCY) {
    if (index && performance.now() >= stopAt) return rows[index - 1]?._id
    let interrupted = false

    await Promise.all(
      rows.slice(index, index + CONCURRENCY).map(async (row) => {
        if (row.provider !== 'gmail') return
        const scope = { teamId: row.teamId, userId: row.ownerUserId }

        try {
          if (!(await getTeamMembership(scope.userId, scope.teamId)) || !(await mailActive(scope)))
            return
          await runMail(scope, async (run) => {
            for (const item of row.followUps ?? []) {
              const remaining = stopAt - performance.now()

              if (remaining <= 0) {
                interrupted = true

                return
              }
              const { state } = await inspectWatch(
                { scope, run, connection, now },
                row,
                item,
                'sweep',
                Math.min(20_000, Math.ceil(remaining)),
              )

              if (
                state !== 'closed' &&
                state !== 'pending' &&
                state !== 'review' &&
                state !== 'unavailable'
              )
                continue
              stats.checks++
              if (state === 'unavailable') stats.failures++
              stats.maxLagMs = Math.max(
                stats.maxLagMs,
                now().getTime() - Math.max(Date.parse(item.nextAt), item.checkAt?.getTime() ?? 0),
              )
            }
          })
        } catch {
          stats.failures++
        }
      }),
    )
    // Resume before a partially processed wave. Completed watches have already moved their check time.
    if (interrupted) return rows[index - 1]?._id ?? after
  }

  return rows.length === BATCH ? rows.at(-1)?._id : undefined
}

export async function drainFollowUps(
  connection: WatchContext['connection'],
  now: () => Date = () => new Date(),
  cursor?: string,
  budgetMs = DRAIN_BUDGET,
) {
  const stopAt = performance.now() + budgetMs
  const stats = counters()
  let after = cursor

  do {
    after = await sweepFollowUps(connection, now, after, stats, stopAt)
  } while (after && performance.now() < stopAt)

  return { after, ...stats }
}

let timer: ReturnType<typeof setInterval> | undefined
let sweeping = false
let after: string | undefined

export function startFollowUpSweeper() {
  if (timer || !mailEnabled() || !followUpsEnabled() || !mailSealingReady()) return
  const connection = createGmailConnection()
  const tick = () => {
    if (sweeping) return
    sweeping = true
    void drainFollowUps(connection, undefined, after)
      .then(({ after: next, checks, failures, maxLagMs }) => {
        after = next
        if (checks || failures)
          logEvent('info', 'mexerica.mail.follow_up_checks', {
            checks,
            failures,
            max_lag_ms: maxLagMs,
            has_backlog: Boolean(next),
          })
      })
      .catch(() => {
        logError('mexerica.mail.follow_up_sweep_failed', new Error('Follow-up sweep failed'))
      })
      .finally(() => {
        sweeping = false
      })
  }

  timer = setInterval(tick, MINUTE)
  timer.unref()
  tick()
}

export function stopFollowUpSweeper() {
  clearInterval(timer)
  timer = undefined
}
