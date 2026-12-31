// Fixed GraphQL documents for the issues of a linked project; values travel only as variables.
const STATE = 'id name type color position'
const PERSON = 'id name avatarUrl'
const LABEL = 'id name color'
const CYCLE = 'id name number startsAt endsAt'
const TEAM = 'id key name visibility'
const TEAMS_SEEN = 'teams(first: 10) { nodes { visibility } }'
const PAGE = 'pageInfo { hasNextPage endCursor }'
const ORG = 'organization { id }'

const ISSUE = `
  id identifier title url priority estimate dueDate sortOrder createdAt updatedAt
  state { ${STATE} }
  assignee { ${PERSON} }
  labels(first: 20) { nodes { ${LABEL} } }
  cycle { ${CYCLE} }
  project { id name }
  team { ${TEAM} }
`

const REF = `
  id identifier title url
  state { ${STATE} }
  team { ${TEAM} }
  project { id name }
`

const COMMENT = `id body url createdAt updatedAt parent { id } user { ${PERSON} }`

export const ORGANIZATION_QUERY = 'query ProjectIssuesOrganization { organization { id name } }'

export const TEAM_NAME_QUERY = `
  query ProjectIssuesTeamName($id: String!) { ${ORG} team(id: $id) { ${TEAM} } }
`

export const PROJECT_NAME_QUERY = `
  query ProjectIssuesProjectName($id: String!) {
    ${ORG}
    project(id: $id) { id name teams(first: 50) { nodes { visibility } } }
  }
`

export const OPTIONS_QUERY = `
  query ProjectIssuesOptions($teamsAfter: String, $projectsAfter: String) {
    ${ORG}
    teams(first: 50, after: $teamsAfter) { nodes { ${TEAM} } ${PAGE} }
    projects(first: 50, after: $projectsAfter) { nodes { id name ${TEAMS_SEEN} } ${PAGE} }
  }
`

export const ISSUES_QUERY = `
  query ProjectIssuesList($filter: IssueFilter, $first: Int!, $after: String) {
    ${ORG}
    issues(filter: $filter, first: $first, after: $after, orderBy: updatedAt) {
      nodes { ${ISSUE} }
      ${PAGE}
    }
  }
`

export const ISSUE_QUERY = `
  query ProjectIssuesOne($id: String!) { ${ORG} issue(id: $id) { ${ISSUE} } }
`

export const ISSUE_DETAIL_QUERY = `
  query ProjectIssuesDetail($id: String!) {
    ${ORG}
    issue(id: $id) {
      ${ISSUE}
      description
      parent { ${REF} }
      children(first: 50) { nodes { ${REF} } }
      relations(first: 50) { nodes { id type relatedIssue { ${REF} } } }
      inverseRelations(first: 50) { nodes { id type issue { ${REF} } } }
      attachments(first: 50) { nodes { id title subtitle url sourceType createdAt } }
    }
  }
`

export const ISSUE_ACTIVITY_QUERY = `
  query ProjectIssuesActivity($id: String!, $commentsAfter: String, $historyAfter: String) {
    ${ORG}
    issue(id: $id) {
      team { id visibility }
      project { id }
      comments(first: 25, after: $commentsAfter) { nodes { ${COMMENT} } ${PAGE} }
      history(first: 25, after: $historyAfter) {
        nodes {
          id createdAt updatedDescription
          actor { ${PERSON} }
          fromState { ${STATE} team { visibility } }
          toState { ${STATE} team { visibility } }
          fromAssignee { ${PERSON} }
          toAssignee { ${PERSON} }
          fromPriority toPriority fromTitle toTitle fromDueDate toDueDate fromEstimate toEstimate
          fromCycle { ${CYCLE} team { visibility } }
          toCycle { ${CYCLE} team { visibility } }
          fromProject { id name ${TEAMS_SEEN} }
          toProject { id name ${TEAMS_SEEN} }
          addedLabels { ${LABEL} }
          removedLabels { ${LABEL} }
        }
        ${PAGE}
      }
    }
  }
`

export const ALL_TEAMS_QUERY = `
  query ProjectIssuesTeams($after: String) {
    ${ORG}
    teams(first: 10, after: $after) { nodes { id visibility } ${PAGE} }
  }
`

export const PROJECT_TEAMS_QUERY = `
  query ProjectIssuesProjectTeams($id: String!) {
    ${ORG}
    project(id: $id) { teams(first: 50) { nodes { id visibility } } }
  }
`

export const TEAM_META_QUERY = `
  query ProjectIssuesTeamMeta($id: String!) {
    ${ORG}
    team(id: $id) {
      ${TEAM}
      states(first: 100) { nodes { ${STATE} } }
      labels(first: 100) { nodes { ${LABEL} } }
      members(first: 100) { nodes { ${PERSON} } }
      cycles(first: 50) { nodes { ${CYCLE} completedAt } }
    }
  }
`

export const WORKSPACE_LABELS_QUERY = `
  query ProjectIssuesWorkspaceLabels {
    ${ORG}
    issueLabels(first: 100, filter: { team: { null: true } }) { nodes { ${LABEL} } }
  }
`

export const COMMENT_QUERY = `
  query ProjectIssuesComment($id: String!) {
    comment(id: $id) { ${COMMENT} issue { id } }
  }
`

export const CREATE_ISSUE_MUTATION = `
  mutation ProjectIssuesCreate($input: IssueCreateInput!) {
    issueCreate(input: $input) { success issue { ${ISSUE} } }
  }
`

export const UPDATE_ISSUE_MUTATION = `
  mutation ProjectIssuesUpdate($id: String!, $input: IssueUpdateInput!) {
    issueUpdate(id: $id, input: $input) { success issue { ${ISSUE} } }
  }
`

export const CREATE_COMMENT_MUTATION = `
  mutation ProjectIssuesCommentCreate($input: CommentCreateInput!) {
    commentCreate(input: $input) { success comment { ${COMMENT} } }
  }
`
