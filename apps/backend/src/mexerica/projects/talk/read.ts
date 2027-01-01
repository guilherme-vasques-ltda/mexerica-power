// A project's conversation as one person reads it (MEP-2716): what was said, and where their own
// runs stand. Nobody sees whether a colleague's AI or computer was missing.
import { getNuphosUserById } from '@/lib/identity/auth'

import { requireTalk } from './access'
import { PROJECT_SEAT, STALE_MS, talkMessages, talkRuns } from './store'

import type { TalkScope } from './access'
import type { ProjectDoc } from '../schema'

const SHOWN = 100

async function nameOf(userId: string) {
  const user = userId ? await getNuphosUserById(userId) : null

  return user?.name || user?.username || ''
}

/** For the notice to whoever asks: when the project's instructions or rules changed, and by whom. */
async function guidanceOf({ guidanceChanged }: ProjectDoc) {
  if (!guidanceChanged) return null
  const { userId, at, what = 'instructions' } = guidanceChanged

  return { at, what, by: { userId, name: await nameOf(userId) } }
}

const joinedOf = ({ talkJoined = [] }: ProjectDoc) =>
  Promise.all(talkJoined.map(async ({ userId, at }) => ({ at, name: await nameOf(userId) })))

export async function readTalk(scope: TalkScope) {
  const project = await requireTalk(scope)
  const [guidance, joined] = await Promise.all([guidanceOf(project), joinedOf(project)])
  const { teamId, projectId, userId } = scope
  // The person's own Agents that were asked here before: the first time asks for a confirmation.
  const cited = await talkRuns().distinct('agentId', { teamId, projectId, userId })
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
    joined,
    opened: project.talkOpenedAt ?? null,
    cited: cited.filter((agentId) => agentId !== PROJECT_SEAT),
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
