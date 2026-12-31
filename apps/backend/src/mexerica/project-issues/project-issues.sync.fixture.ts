// The fake Linear's answers to the automatic updates.
import { conflict, missing, ok, page } from './project-issues.views.fixture'
import { matches } from './project-issues.filter.fixture'

import type { Answer } from './project-issues.views.fixture'

export const STATES = [
  { id: 'st-backlog', type: 'backlog', position: 1 },
  { id: 'st-todo', type: 'unstarted', position: 1 },
  { id: 'st-doing', type: 'started', position: 1 },
  { id: 'st-review', type: 'started', position: 2 },
  { id: 'st-done', type: 'completed', position: 1 },
  { id: 'st-canceled', type: 'canceled', position: 1 },
]

export const stateOf = (issue: { stateId?: string }) =>
  STATES.find((each) => each.id === issue.stateId) ?? STATES[1]!

export const SYNC_ANSWERS: Record<string, Answer> = {
  ProjectIssuesSyncIssue: (view, { id }) => {
    const found = view.find(id)

    if (!found) return missing()

    return ok(view, {
      viewer: view.viewer,
      issue: {
        id: found.id,
        url: `https://linear.app/sample/issue/${found.id}`,
        state: stateOf(found),
        assignee: found.assigneeId ? { id: found.assigneeId } : null,
        project: found.projectId ? { id: found.projectId } : null,
        children: page(view.childrenOf(found.id).map((each) => ({ state: stateOf(each) }))),
        team: {
          ...view.team(found.teamId),
          states: { nodes: STATES },
          gitAutomationStates: { nodes: view.data.automations },
        },
      },
    })
  },
  ProjectIssuesAttach: (view, variables) => {
    const { issueId, url } = variables as unknown as { issueId: string; url: string }

    view.data.attachments.add(`${issueId} ${url}`)
    if (view.data.faults.attachExists) return conflict()

    return { data: { attachmentLinkURL: { success: true } } }
  },
  ProjectIssuesVisible: (view, { filter }) =>
    ok(view, {
      issues: page(
        view
          .mine()
          .filter((each) => matches(each, filter, view.team))
          .map((each) => ({
            id: each.id,
            team: view.team(each.teamId),
            project: each.projectId ? { id: each.projectId } : null,
          })),
      ),
    }),
}
