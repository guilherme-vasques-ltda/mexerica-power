// An agent nesting a conversation: the check that it stays in its project and the write are one
// step for each person, since moving any conversation above it changes the answer. So is the check
// that it reaches no more there than where it was.
import { setConversationParent } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { assertReachesNoMore } from '../held-access'
import { isSlackCardLockError, withDistributedSlackCardLock } from '../slack-decision-lock'

import { assertStaysInProject } from './github-scope'

export async function nestInProject(
  owner: { userId: string; teamId: string | undefined },
  sessionId: string,
  parentSessionId: string | null,
): ReturnType<typeof setConversationParent> {
  const { userId, teamId } = owner

  try {
    // The lease is a plain one by key, shared by every server; only its name is Slack's.
    return await withDistributedSlackCardLock(`nesting:${userId}`, async () => {
      await assertStaysInProject(owner, sessionId, parentSessionId)
      await assertReachesNoMore(userId, sessionId, parentSessionId)

      return setConversationParent(sessionId, userId, teamId, parentSessionId)
    })
  } catch (error) {
    if (!isSlackCardLockError(error)) throw error
    throw new AppError(503, 'nesting_busy', 'Other threads are being moved. Try again in a moment.')
  }
}
