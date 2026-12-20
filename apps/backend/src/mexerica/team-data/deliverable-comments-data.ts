// What the comments on deliverables keep (MEP-1306), for the registry. Listed before the
// deliverables and the projects, so a person's erasure still finds which projects go with them.
import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const comments = () => db().collection('mexerica_deliverable_comments')
const projects = () =>
  db().collection<{ _id: string; teamId: string; createdBy: string; visibility: string }>(
    'mexerica_projects',
  )

export const DELIVERABLE_COMMENTS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_deliverable_comments',
  holds:
    'Comments on project deliverables: the quoted passage, the comment, its replies, its state and who wrote or resolved it',
  exported: false,
  why: 'They belong to the deliverables, which are not in the ZIP either',
  eraseTeam: (teamId) => comments().deleteMany({ teamId: sameTeam(teamId) }),
  // The person's own projects go with them, comments and all; elsewhere the comments stay without
  // their name on them.
  eraseAccount: async (userId) => {
    const own = await projects()
      .find(
        { createdBy: userId, visibility: { $ne: 'team' } },
        { projection: { _id: 1, teamId: 1 } },
      )
      .toArray()

    if (own.length)
      await comments().deleteMany({
        $or: own.map((project) => ({ teamId: project.teamId, projectId: project._id })),
      })
    await comments().updateMany({ 'author.userId': userId }, { $set: { 'author.userId': '' } })
    await comments().updateMany(
      { 'replies.author.userId': userId },
      { $set: { 'replies.$[mine].author.userId': '' } },
      { arrayFilters: [{ 'mine.author.userId': userId }] },
    )
    await comments().updateMany({ resolvedBy: userId }, { $set: { resolvedBy: '' } })
  },
}
