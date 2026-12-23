// Mexerica (MEP-1574, slice 7): three checks in a row that could not read pause the Trigger
// and tell its owner once. It reuses the Trigger auto-pause's own pause, push and language pieces.
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { pauseTrigger } from '@/lib/agent/trigger-executor-authorization'
import { logEvent } from '@/lib/observability'
import { notifyNudge } from '@/lib/push/notify-entry'

import { accountLanguage, fillTemplate, pushTemplate } from '../../push-copy'

import { gateStateKey } from './state'
import { READS_ERRORS_BEFORE_PAUSE } from './types'

import type { GateOwnerRef, GateStateStore } from './state'

export type GatePauseDeps = {
  /** Pauses the Trigger; false when it was not active any more. Returns its name for the push. */
  pause: (
    ref: GateOwnerRef,
    reason: string,
    now: Date,
  ) => Promise<{ name: string; sessionId?: string } | null>
  notify: typeof notifyNudge
  language: (userId: string) => Promise<string>
}

const MAX_NAME = 60

export const GATE_PAUSE_REASON = `Paused after ${String(READS_ERRORS_BEFORE_PAUSE)} checks before waking in a row could not read. Review the check, then turn it back on.`

async function pauseSource(ref: GateOwnerRef, reason: string, now: Date) {
  if (!ObjectId.isValid(ref.sourceId)) return null
  const _id = new ObjectId(ref.sourceId)

  const real = agentTriggers()
  // Both writes carry the consent the run belongs to in their own filter: a run of an older consent,
  // a gate taken back or away, or another kind of check pauses nothing.
  const fence = {
    'scheduledGate.kind': 'reads',
    'scheduledGate.ownerConsent.approvedAt': new Date(ref.consentAt),
    'scheduledGate.ownerConsent.revokedAt': { $exists: false },
  }
  const triggers = {
    updateOne: (filter: object, update: object, options?: object) =>
      real.updateOne({ ...filter, ...fence } as never, update as never, options as never),
  } as Pick<typeof real, 'updateOne'>
  const trigger = await real.findOne({ _id, enabled: true, ...fence })

  if (!trigger) return null
  if (!(await pauseTrigger(trigger, reason, now, triggers, 'failed_runs'))) return null
  await triggers.updateOne({ _id }, { $set: { autoPausedAt: now, autoPauseReason: reason } })

  return { name: trigger.name, sessionId: trigger.targetSessionId }
}

export const liveGatePauseDeps: GatePauseDeps = {
  pause: pauseSource,
  notify: notifyNudge,
  language: accountLanguage,
}

/** The streak reached its limit: pause, then tell the owner only if nobody was told before. */
export async function pauseAfterErrors(
  ref: GateOwnerRef,
  store: GateStateStore,
  now: Date,
  deps: GatePauseDeps = liveGatePauseDeps,
): Promise<boolean> {
  const paused = await deps.pause(ref, GATE_PAUSE_REASON, now)

  await store.markPaused(gateStateKey(ref.source, ref.sourceId), now, ref.consentAt)
  if (!paused) return false
  logEvent('warn', 'mexerica.scheduled_gate.reads_auto_paused', {
    source: ref.source,
    source_id: ref.sourceId,
    team_id: ref.teamId,
  })
  if (!paused.sessionId) return true
  if (!(await store.claimNotice(gateStateKey(ref.source, ref.sourceId), now, ref.consentAt)))
    return true
  const language = await deps.language(ref.userId)

  deps.notify([ref.userId], {
    kind: 'routine',
    sessionId: paused.sessionId,
    teamId: ref.teamId,
    title: pushTemplate(language, 'gatePausedTitle'),
    body: fillTemplate(pushTemplate(language, 'gatePausedBody'), {
      name: paused.name.slice(0, MAX_NAME),
      count: READS_ERRORS_BEFORE_PAUSE,
    }),
  })

  return true
}
