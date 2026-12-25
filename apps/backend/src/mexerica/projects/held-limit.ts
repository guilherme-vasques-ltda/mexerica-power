// The project a conversation is held to without being in it: it left a Bot of that project, or an
// agent of it made it. It limits the repositories (github-scope.ts) and gives nothing of the project.
import { db } from '@/lib/db'

import type { ClientSession } from 'mongodb'

type ProjectLimit = {
  /** The conversation's id. */
  _id: string
  teamId: string
  userId: string
  projectId: string
}

export const PROJECT_LIMITS_COLLECTION = 'mexerica_project_limits'

export const projectLimits = () => db().collection<ProjectLimit>(PROJECT_LIMITS_COLLECTION)

export const projectLimitOf = async (sessionId: string): Promise<string | undefined> =>
  (await projectLimits().findOne({ _id: sessionId }))?.projectId

/** One already held to a project stays held to that one. */
export async function holdToProject(
  { sessionId, ...row }: { sessionId: string } & Omit<ProjectLimit, '_id'>,
  session?: ClientSession,
): Promise<void> {
  await projectLimits().updateOne(
    { _id: sessionId },
    { $setOnInsert: row },
    { upsert: true, session },
  )
}

export const releaseFromProject = (sessionId: string, teamId: string) =>
  projectLimits().deleteOne({ _id: sessionId, teamId })
