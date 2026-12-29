import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'

import { mailAccounts, mailSealingReady } from './accounts'
import { inspectWatch } from './follow-up-inspect'
import { followUpsEnabled } from './follow-up-guard'
import { createGmailConnection } from './gmail-connection'
import { mailActive, mailEnabled, runMail } from './plugin'

import type { WatchContext } from './follow-up-guard'

const MINUTE = 60_000
const BATCH = 24

export async function sweepFollowUps(
  connection: WatchContext['connection'],
  now = () => new Date(),
  after?: string,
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

  for (const row of rows) {
    if (row.provider !== 'gmail') continue
    const scope = { teamId: row.teamId, userId: row.ownerUserId }

    try {
      if (!(await getTeamMembership(scope.userId, scope.teamId)) || !(await mailActive(scope)))
        continue
      await runMail(scope, async (run) => {
        for (const item of row.followUps ?? [])
          await inspectWatch({ scope, run, connection, now }, row, item)
      })
    } catch {
      // No addresses, identifiers or provider errors in diagnostics.
      logError('mexerica.mail.follow_up_worker_failed', new Error('Follow-up check failed'))
    }
  }

  return rows.length === BATCH ? rows.at(-1)?._id : undefined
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
    void sweepFollowUps(connection, undefined, after)
      .then((next) => {
        after = next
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
