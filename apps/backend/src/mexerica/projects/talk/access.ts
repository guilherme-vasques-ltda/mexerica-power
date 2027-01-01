// Who may read and write a project's conversation (MEP-2716): a member of the team who sees the
// project, while it is shared. Asked again at every read, send and copy.
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { canSeeProject } from '../access'
import { mongoProjectStore, projects } from '../store'

import type { ProjectDoc } from '../schema'
import type { ClientSession } from 'mongodb'

export type TalkScope = { userId: string; teamId: string; projectId: string }

export const talkGone = () => new AppError(404, 'project_not_found', 'Project not found')

export async function sharedProject({ userId, teamId, projectId }: TalkScope) {
  if (!(await getTeamMembership(userId, teamId))) return null
  const project = await mongoProjectStore.get(teamId, projectId)

  return project && project.visibility !== 'private' && canSeeProject(project, userId)
    ? project
    : null
}

export async function requireTalk(scope: TalkScope): Promise<ProjectDoc> {
  const project = await sharedProject(scope)

  if (!project) throw talkGone()

  return project
}

/**
 * The same rule inside a write: it touches the project, so a change of who sees it, or its
 * deletion, cannot land between the check and what is written. Also numbers the message.
 */
export async function holdTalk(
  { userId, teamId, projectId }: TalkScope,
  session: ClientSession,
): Promise<number> {
  const held = await projects().findOneAndUpdate(
    {
      _id: projectId,
      teamId,
      $or: [
        { visibility: 'team' },
        { visibility: 'members', $or: [{ createdBy: userId }, { memberIds: userId }] },
      ],
    },
    { $inc: { talkSeq: 1 } },
    { session, returnDocument: 'after', projection: { talkSeq: 1 } },
  )
  const seq = (held as { talkSeq?: number } | null)?.talkSeq

  if (seq === undefined) throw talkGone()

  return seq
}
