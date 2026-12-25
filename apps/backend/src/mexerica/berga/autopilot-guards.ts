// The stored side of the automatic-check guards: which notices came from a scheduled round, up to
// where the member has read them, and the pause when they pile up.
import { logError } from '@/lib/observability'

import { listAutopilotProposals, runAutopilotDiagnostic } from './autopilot'
import { defaultGateDeps, classifyProposalsFreshness } from './autopilot-gate'
import { guardLimits } from './autopilot-guards-policy'
import { countOpenedNotices } from './autopilot-review'
import { REVIEW_CLOSED } from './autopilot-review-policy'
import { recordScheduleEvent } from './autopilot-schedule-events'
import { autopilotSettings } from './autopilot-scheduler-store'
import { normalizeAutopilotScope } from './autopilot-settings-policy'
import { autopilotProposals, markAutopilotStale, openOrExpiredSending } from './autopilot-store'
import { DAY } from './brief-policy'
import { directorReadiness } from './director-autonomy'
import { inFocus, classifyRow } from './director-gate'
import { readDirector } from './director-store'

import type { AutopilotDeps } from './autopilot'
import type { GateDeps } from './autopilot-gate'
import type { ClaimedSchedule } from './autopilot-scheduler-store'
import type { AutopilotSettingsDoc } from './autopilot-settings-policy'
import type { AutopilotProposalView } from './autopilot-store'
import type { Scope } from './proposal-store'

const MAX_UNREAD_CHECKED = 50

/** The scheduled round. Only its notices count as unread later, never a manual check's. */
export async function runScheduledDiagnostic(
  scope: Scope,
  locale: string,
  onCreated?: (proposalId: string) => void,
) {
  const ids: string[] = []
  // The two schedulers share a claim per owner message. Leave autonomous tasks in focus to
  // the Director so a faster scan cannot pre-empt the chosen model, lessons or spending limit.
  const doc = await readDirector(scope)
  const focus =
    doc?.settings.mode === 'autonomous' && (await directorReadiness(scope)).autonomousReady
      ? doc.settings.focus
      : undefined
  const result = await runAutopilotDiagnostic(scope, locale, {
    gate: focus
      ? {
          findIdleCandidates: async (s, since, quietBefore) => {
            const rows = await defaultGateDeps.findIdleCandidates(s, since, quietBefore)
            const now = new Date()

            return rows.filter(
              (row) => !inFocus(row, focus) || !classifyRow(row, s.userId, now).ownPrivate,
            )
          },
        }
      : undefined,
    onCreated: (id) => {
      ids.push(id)
      onCreated?.(id)
    },
  })

  if (ids.length > 0) {
    await autopilotProposals()
      .updateMany(
        { _id: { $in: ids }, ...normalizeAutopilotScope(scope) },
        { $set: { scheduled: true } },
      )
      .catch((error: unknown) => {
        logError('mexerica.berga.autopilot_notice_origin_failed', error, { team_id: scope.teamId })
      })
  }

  return result
}

/** Records that the member was shown these notices. A poll that brings nothing new writes nothing. */
export async function markNoticesRead(
  scope: Scope,
  shown: readonly Pick<AutopilotProposalView, 'id' | 'analyzedAt'>[],
): Promise<void> {
  if (!shown.length) return
  const newest = new Date(Math.max(...shown.map((item) => Date.parse(item.analyzedAt))))

  try {
    const before = await autopilotSettings().findOneAndUpdate(
      { ...normalizeAutopilotScope(scope), noticesReadThrough: { $not: { $gte: newest } } },
      { $set: { noticesReadThrough: newest } },
      { returnDocument: 'before' },
    )

    if (before) await countOpenedNotices(scope, shown, before.noticesReadThrough)
  } catch (error) {
    logError('mexerica.berga.autopilot_notice_read_failed', error, { team_id: scope.teamId })
  }
}

/** The notices as the member opens them, which is what reading them means here. */
export async function showNotices(scope: Scope, overrides?: Partial<AutopilotDeps>) {
  const proposals = await listAutopilotProposals(scope, overrides)

  await markNoticesRead(scope, proposals)

  return proposals
}

/** A check the member asked for: its answer shows every open notice too. */
export async function checkNow(scope: Scope, locale = 'en', overrides?: Partial<AutopilotDeps>) {
  const result = await runAutopilotDiagnostic(scope, locale, overrides)

  await markNoticesRead(scope, result.proposals)

  return result
}

/** Unread notices past the member's window whose task still waits; an answered task is not ignored. */
async function countIgnoredNotices(
  account: AutopilotSettingsDoc,
  now: Date,
  gate?: Partial<GateDeps>,
): Promise<number> {
  const scope = normalizeAutopilotScope(account)
  const { unreadPauseLimit, unreadPauseDays } = guardLimits(account)
  const docs = await autopilotProposals()
    .find({
      ...scope,
      scheduled: true,
      ...openOrExpiredSending(now),
      purgeAt: { $gt: now },
      analyzedAt: {
        $lte: new Date(now.getTime() - unreadPauseDays * DAY),
        ...(account.noticesReadThrough ? { $gt: account.noticesReadThrough } : {}),
      },
    })
    .sort({ analyzedAt: -1 })
    .limit(MAX_UNREAD_CHECKED)
    .toArray()

  if (docs.length < unreadPauseLimit) return 0
  const { staleIds, hiddenIds } = await classifyProposalsFreshness(scope, docs, {
    ...gate,
    now: () => now,
  })

  await markAutopilotStale(scope, staleIds, now)

  return docs.length - staleIds.length - hiddenIds.length
}

/**
 * Pauses the claimed schedule when its notices went unread past the member's limit. The write only
 * lands if the member neither read a notice nor changed the settings since the claim, so a doubt
 * or a failure leaves the checks running.
 */
export async function pauseForUnreadNotices(
  { account, scanLeaseId }: ClaimedSchedule,
  now: Date,
  gate?: Partial<GateDeps>,
): Promise<boolean> {
  const { unreadPauseLimit } = guardLimits(account)

  if (unreadPauseLimit === 0) return false
  try {
    const unread = await countIgnoredNotices(account, now, gate)

    if (unread < unreadPauseLimit) return false
    const scope = normalizeAutopilotScope(account)
    const paused = await autopilotSettings().updateOne(
      {
        ...scope,
        scanLeaseId,
        scheduleEnabled: true,
        paused: false,
        revision: account.revision,
        noticesReadThrough: account.noticesReadThrough ?? { $exists: false },
      },
      {
        $set: {
          paused: true,
          pausedReason: 'unread_notices',
          pausedAt: now,
          pausedUnread: unread,
          reviewHeldAt: now,
          updatedAt: now,
        },
        $unset: { nextScanAt: '', scanLeaseId: '', scanDueAt: '', ...REVIEW_CLOSED },
        $inc: { revision: 1 },
      },
    )

    if (paused.modifiedCount !== 1) return false
    await recordScheduleEvent(scope, { event: 'paused_unread', unread }, now)

    return true
  } catch (error) {
    logError('mexerica.berga.autopilot_unread_pause_failed', error, { team_id: account.teamId })

    return false
  }
}
