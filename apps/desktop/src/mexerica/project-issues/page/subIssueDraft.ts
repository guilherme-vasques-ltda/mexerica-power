import type { Issue, IssueDraft } from '../../../../shared/mexerica/project-issues/model'

/** A new sub-issue starts where its parent is: same team, project and cycle. */
export const subIssueDraft = (parent: Issue, id: string, title: string): IssueDraft => ({
  id,
  title,
  parentId: parent.id,
  teamId: parent.team.id,
  ...(parent.project && { projectId: parent.project.id }),
  ...(parent.cycle && { cycleId: parent.cycle.id }),
})
