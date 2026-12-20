// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { autopilotAudit } from './autopilot-audit'
import { normalizeAutopilotScope } from './autopilot-settings-policy'

import type { AutopilotAuditDoc } from './autopilot-audit'
import type { AutopilotReasonCode } from './autopilot-store'
import type { Scope } from './proposal-store'

/**
 * Same stall condition repeating across 3 consecutive autonomous nudges without a new
 * human message means the task is genuinely blocked and must wait for the owner instead
 * of nudging in a loop.
 */
export const CONSECUTIVE_BLOCK_THRESHOLD = 3

/** Pure counter over recent auto-send records, newest first. */
export function countConsecutiveReasonStreak(
  entries: readonly Pick<AutopilotAuditDoc, 'reasonCode' | 'lastHumanMessageId'>[],
  reasonCode: AutopilotReasonCode,
  lastHumanMessageId: string,
): number {
  let streak = 0

  for (const entry of entries) {
    if (entry.reasonCode !== reasonCode || entry.lastHumanMessageId !== lastHumanMessageId) break
    streak += 1
  }

  return streak
}

/**
 * Counts consecutive recent autonomous nudges for this task that hit the exact same
 * reasonCode since the latest human message. A new human message resets the streak.
 */
export async function countConsecutiveAutoNudges(
  scope: Scope,
  sessionId: string,
  reasonCode: AutopilotReasonCode,
  lastHumanMessageId: string,
): Promise<number> {
  const normalized = normalizeAutopilotScope(scope)
  const recent = await autopilotAudit()
    .find(
      {
        teamId: normalized.teamId,
        userId: normalized.userId,
        sessionId,
        mode: 'auto',
        outcome: { $in: ['sent_auto', 'timed_out'] },
      },
      { projection: { reasonCode: 1, lastHumanMessageId: 1 } },
    )
    .sort({ createdAt: -1 })
    .limit(CONSECUTIVE_BLOCK_THRESHOLD)
    .toArray()

  return countConsecutiveReasonStreak(recent, reasonCode, lastHumanMessageId)
}
