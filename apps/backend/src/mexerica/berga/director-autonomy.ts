// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db/shared'
import { config } from '@/config'

import { allows, preferences } from '../memory-control/settings'

import { readAutopilotSettingsDoc } from './autopilot-settings'
import { autopilotProposals } from './autopilot-store'
import { DAY } from './brief-policy'
import { habitFor } from './director-habit'
import { learnedChoice } from './director-preference'
import { readDirector } from './director-store'

import type { AutopilotProposalDoc } from './autopilot-types'
import type { DirectorDoc } from './director-store'
import type { Scope } from './proposal-store'

function available() {
  const { directorEnabled, schedulerEnabled, autonomousEnabled } = config.mexericaBergaAutopilot

  return directorEnabled && schedulerEnabled && autonomousEnabled
}

/** The Director shares the existing consent, pause, rate limits and kill switches. */
export async function directorReadiness(scope: Scope) {
  if (!available()) return { autonomousReady: false, autonomousBlockedReason: 'disabled' }
  const settings = await readAutopilotSettingsDoc(scope)

  if (!settings?.scheduleEnabled || !settings.autonomousEnabled || !settings.autonomousEnabledAt)
    return { autonomousReady: false, autonomousBlockedReason: 'needs_auto_replies' }
  if (settings.paused) return { autonomousReady: false, autonomousBlockedReason: 'paused' }

  return { autonomousReady: true }
}

type Decision = Pick<AutopilotProposalDoc, 'status' | 'acceptedSuggestion'>

/** A fresh transient failure can retry once. A correction or dismissal stops either habit. */
export function learnedContinuation(reason: string, latest: Decision[]): boolean {
  if (reason === 'transient_failure' && !latest.length) return true
  if (reason !== 'awaiting_confirmation' && reason !== 'transient_failure') return false

  return (
    latest.length === 2 &&
    latest.every((item) => item.status === 'sent' && item.acceptedSuggestion === true)
  )
}

/** Learn from the owner's actual choices, never from another automatic reply or from chat text. */
async function followsChoices(
  scope: Scope,
  proposal: AutopilotProposalDoc,
  director: DirectorDoc,
  now: Date,
) {
  const confirmation = proposal.reasonCode === 'awaiting_confirmation'

  if (confirmation && !proposal.habitKey) return false
  const prefs = await preferences(scope)

  if (!allows(prefs, proposal.sessionId)) return false
  const room =
    confirmation && director.lessons?.some((lesson) => lesson.preference?.key === 'tests')
      ? await agentConversations().findOne({
          teamId: scope.teamId,
          userId: scope.userId,
          sessionId: proposal.sessionId,
        })
      : null
  const preference =
    room && habitFor(room, 'tests') === proposal.habitKey
      ? learnedChoice(
          director,
          proposal.projectId,
          'tests',
          (id) => allows(prefs, id),
          proposal.habitKey,
        )
      : undefined

  if (preference === 'ask') return false
  const since = new Date(
    Math.max(
      now.getTime() - 30 * DAY,
      director.learnSince?.getTime() ?? director.enrolledAt.getTime(),
    ),
  )
  const latest = await autopilotProposals()
    .find(
      {
        teamId: scope.teamId,
        userId: scope.userId,
        reasonCode: proposal.reasonCode,
        ...(confirmation ? { habitKey: proposal.habitKey } : {}),
        verdict: 'nudge',
        ...(proposal.projectId
          ? { projectId: proposal.projectId }
          : { sessionId: proposal.sessionId, projectId: { $exists: false } }),
        updatedAt: { $gt: since, $lte: now },
        purgeAt: { $gt: now },
        $or: [{ status: 'dismissed' }, { status: 'sent', deliveryMode: 'assisted' }],
      },
      { projection: { status: 1, sessionId: 1, acceptedSuggestion: 1 } },
    )
    .sort({ updatedAt: -1, _id: -1 })
    .limit(2)
    .toArray()

  return (
    latest.every((item) => allows(prefs, item.sessionId)) &&
    (learnedContinuation(proposal.reasonCode, latest) ||
      (preference === 'continue' &&
        latest.every((item) => item.status === 'sent' && item.acceptedSuggestion)))
  )
}

/** Recheck after the session lock. A different wake, a stop, a reset or changed settings win. */
export async function directorAllowsAuto(scope: Scope, proposal: AutopilotProposalDoc, now: Date) {
  const wake = proposal.directorWake
  const director = await readDirector(scope)

  if (
    wake &&
    (!available() ||
      director?.wakeLeaseId !== wake.leaseId ||
      director.revision !== wake.revision ||
      director.settings.mode !== 'autonomous' ||
      !director.nextWakeAt ||
      director.nextWakeAt <= now)
  )
    return false

  // An already-running scan may have started before a settings change. It cannot bypass the Director.
  if (!director || director.settings.mode !== 'autonomous' || !available()) return !wake
  const focus = director.settings.focus
  const inScope =
    focus.kind === 'all' ||
    (focus.kind === 'projects'
      ? !!proposal.projectId && focus.projectIds.includes(proposal.projectId)
      : focus.sessionIds.includes(proposal.sessionId))

  if (!inScope) return !wake
  if (!wake) return false

  return followsChoices(scope, proposal, director, now)
}
