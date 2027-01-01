// What the fake Linear answers to each operation of the project issues.
import { COMMENT_ANSWERS } from './project-issues.comments.fixture'
import { matches } from './project-issues.filter.fixture'
import { SYNC_ANSWERS } from './project-issues.sync.fixture'
import { about, conflict, missing, ok, page, viewOf } from './project-issues.views.fixture'

import type { FakeData, Person } from './project-issues.fixture'
import type { Answer, Variables } from './project-issues.views.fixture'

const ISSUE_ANSWERS: Record<string, Answer> = {
  ProjectIssuesList: (view, { filter, first }) => {
    const found = view
      .mine()
      .filter((each) => view.data.faults.ignoreFilter || matches(each, filter, view.team))

    return ok(view, { issues: page(found.slice(0, first).map((each) => view.issue(each))) })
  },
  ProjectIssuesOne: (view, { id }) => about(view, id, (found) => view.issue(found, 100)),
  ProjectIssuesDetail: (view, { id }) =>
    about(view, id, (found) => ({
      ...view.issue(found, 100),
      description: 'body',
      creator: view.viewer,
      above: view.above(found, 5),
      children: { nodes: view.childrenOf(id).map((each) => view.ref(each)) },
      relations: { nodes: [] },
      inverseRelations: { nodes: [] },
      attachments: { nodes: [] },
    })),
  ProjectIssuesActivity: (view, { id }) =>
    about(view, id, (found) => ({
      team: view.team(found.teamId),
      project: found.projectId ? { id: found.projectId } : null,
      comments: page(
        [...view.data.comments.values()]
          .filter((each) => each.issueId === id)
          .map((each) => view.comment(each)),
      ),
      history: page([]),
    })),
  ProjectIssuesChildKeys: (view, { id }) =>
    about(view, id, () => ({
      children: page(
        view.childrenOf(id).map((each) => ({ id: each.id, subIssueSortOrder: each.order ?? null })),
      ),
    })),
  ProjectIssuesParentChain: (view, { id }) =>
    about(view, id, (found) => ({ id, parent: view.above(found, 10) })),
  ProjectIssuesCreate: (view, { input }) => {
    if (view.data.issues.some((each) => each.id === input.id)) return conflict()
    const { id, teamId, title = '', projectId = null, parentId = null } = input
    const made = { id, teamId, projectId, title, parentId }

    view.data.issues.push(made)

    return { data: { issueCreate: { success: true, issue: view.issue(made, 100) } } }
  },
  ProjectIssuesUpdate: (view, { id, input }) => {
    const found = view.find(id)

    if (!found) return missing()
    if (view.data.faults.refuseParent && input.parentId) return view.data.faults.refuseParent
    found.title = input.title ?? found.title
    if (input.parentId !== undefined) found.parentId = input.parentId
    found.order = input.subIssueSortOrder ?? found.order
    found.stateId = input.stateId ?? found.stateId
    found.assigneeId = input.assigneeId ?? found.assigneeId

    return { data: { issueUpdate: { success: true, issue: view.issue(found, 100) } } }
  },
}

const PLACE_ANSWERS: Record<string, Answer> = {
  ProjectIssuesOrganization: (view) => ok(view, {}),
  ProjectIssuesTeamName: (view, { id }) =>
    view.sees(id) ? ok(view, { team: view.team(id) }) : missing(),
  ProjectIssuesProjectName: (view, { id }) => {
    const project = view.projects().find((each) => each.id === id)

    return project ? ok(view, { project }) : missing()
  },
  ProjectIssuesOptions: (view) =>
    ok(view, {
      teams: page(view.person.teams.map((id) => view.team(id))),
      projects: page(view.projects()),
    }),
  ProjectIssuesTeams: (view) => ok(view, { teams: page(view.person.teams.map(view.team)) }),
  ProjectIssuesProjectTeams: (view) =>
    view.projects().length
      ? ok(view, { project: { teams: { nodes: view.data.launchTeams.map(view.team) } } })
      : missing(),
  ProjectIssuesWorkspaceLabels: (view) =>
    ok(view, {
      viewer: view.viewer,
      issueLabels: { nodes: [{ id: 'l1', name: 'Bug', color: '#f00' }] },
    }),
  ProjectIssuesTeamMeta: (view, { id }) =>
    view.sees(id)
      ? ok(view, {
          team: {
            ...view.team(id),
            states: {
              nodes: [{ id: 'state', name: 'Doing', type: 'started', color: '#f80', position: 2 }],
            },
            labels: { nodes: [] },
            members: { nodes: [] },
            cycles: { nodes: [] },
          },
        })
      : missing(),
}

export function answerOf(
  data: FakeData,
  person: Person,
  operation: string,
  variables: Record<string, unknown>,
): object {
  const answer =
    ISSUE_ANSWERS[operation] ??
    PLACE_ANSWERS[operation] ??
    COMMENT_ANSWERS[operation] ??
    SYNC_ANSWERS[operation]
  const sent = variables as Variables

  return answer ? answer(viewOf(data, person, sent), sent) : missing()
}
