// A project's conversation as one person reads it (MEP-2716): what was said, and where their own
// runs stand. Nobody sees whether a colleague's AI or computer was missing.
import { getNuphosUserById } from '@/lib/identity/auth'

import { requireTalk } from './access'
import { STALE_MS, talkMessages, talkRuns } from './store'

import type { TalkScope } from './access'
import type { ProjectDoc } from '../schema'

const SHOWN = 100

/** For the notice to whoever asks: when the project's instructions or rules changed, and by whom. */
async function guidanceOf({ guidanceChanged }: ProjectDoc) {
  if (!guidanceChanged) return null
  const { userId, at } = guidanceChanged
  const user = userId ? await getNuphosUserById(userId) : null

  return { at, by: { userId, name: user?.name || user?.username || '' } }
}

export async function readTalk(scope: TalkScope) {
  const guidance = await guidanceOf(await requireTalk(scope))
  const { teamId, projectId, userId } = scope
  const messages = (
    await talkMessages().find({ teamId, projectId }).sort({ seq: -1 }).limit(SHOWN).toArray()
  ).reverse()
  const runs = await talkRuns()
    .find({ teamId, projectId, userId })
    .sort({ createdAt: -1 })
    .limit(SHOWN)
    .toArray()
  const stale = Date.now() - STALE_MS

  return {
    guidance,
    messages: messages.map(
      ({ _id, teamId: _team, projectId: _project, suspect: _mark, ...one }) => ({
        id: _id.slice(projectId.length + 1),
        ...one,
      }),
    ),
    runs: runs.map(({ messageId, agentId, state, updatedAt }) => ({
      messageId,
      agentId,
      state: state === 'running' && updatedAt.getTime() < stale ? ('failed' as const) : state,
    })),
  }
}
