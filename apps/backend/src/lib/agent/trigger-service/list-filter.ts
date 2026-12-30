import { withoutHiddenSessions } from '@/lib/identity/token-team-scope'

import { liveTriggerShapeFilter } from '../trigger-db'

/**
 * A conversation's Triggers, or without one the caller's own. There is no
 * team-wide list: who may read a conversation's Triggers is checked against
 * the conversation before this filter runs.
 */
export function triggerListFilter(
  scope: { userId: string; teamId?: string },
  targetSessionId?: string,
) {
  if (!scope.teamId) {
    return {
      userId: scope.userId,
      teamId: { $exists: false },
      ...liveTriggerShapeFilter,
      ...withoutHiddenSessions('targetSessionId'),
      ...(targetSessionId ? { targetSessionId } : {}),
    }
  }

  return {
    teamId: scope.teamId,
    ...(targetSessionId ? {} : { userId: scope.userId }),
    ...liveTriggerShapeFilter,
    ...withoutHiddenSessions('targetSessionId'),
    routineAgenda: { $nin: ['review', 'declined'] as const },
    ...(targetSessionId
      ? {
          $or: [{ targetSessionId }, { routineAgendaBotId: targetSessionId, userId: scope.userId }],
        }
      : {}),
  }
}
