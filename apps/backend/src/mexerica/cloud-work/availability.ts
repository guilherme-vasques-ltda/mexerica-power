// Whether a person's next piece of work in a team may go to a cloud computer, for the picker, the
// line shown before sending and Automatic. It only reads: nothing is started, woken or reserved,
// so a start may still be refused, with the same reasons.
import { startRoom } from './spans'

import type { CloudWorkDeps } from './deps'
import type { SpanRefusal } from './spans'

export type CloudRefusal = 'off' | 'no_plan' | 'no_hours' | 'busy'

export type CloudAvailability = {
  available: boolean
  reason?: CloudRefusal
  /** Hours the team may still use this month. */
  hoursLeft: number
}

/** The server's own daily limit is nothing a team can change: to it, the cloud is busy. */
export const cloudReason = (refused: SpanRefusal | 'off'): CloudRefusal =>
  refused === 'server_limit' ? 'busy' : refused

export async function cloudAvailability(
  { teamId, userId }: { teamId: string; userId: string },
  deps: Pick<CloudWorkDeps, 'now' | 'limits' | 'isMember' | 'hasAi'>,
): Promise<CloudAvailability> {
  const now = deps.now()
  const limits = await deps.limits(teamId, now)

  // Someone outside the team learns nothing about its plan.
  if (!limits || !(await deps.isMember(userId, teamId)) || !(await deps.hasAi(userId, teamId)))
    return { available: false, reason: 'off', hoursLeft: 0 }
  if (limits.teamSeconds <= 0) return { available: false, reason: 'no_plan', hoursLeft: 0 }
  const { secondsLeft, refused } = await startRoom(teamId, limits, now)
  const hoursLeft = secondsLeft / 3_600

  return refused
    ? { available: false, reason: cloudReason(refused), hoursLeft }
    : { available: true, hoursLeft }
}
