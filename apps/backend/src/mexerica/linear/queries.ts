// Fixed GraphQL documents owned by this server. The model chooses only the tool and its
// validated arguments; it never supplies GraphQL, and every list asks for at most 50 items.
const ISSUE_FIELDS = `
  id identifier title url priority priorityLabel updatedAt
  state { id name type }
  assignee { id name }
  team { id name key }
  project { id name }
  labels { nodes { id name } }
`

export const ACCOUNTS_QUERY = `
  query LinearAccounts {
    viewer { id name }
    organization { id name urlKey }
    teams(first: 50) { nodes { id name key } }
  }
`

const SEARCH_ORDER = {
  updated_desc: 'orderBy: updatedAt',
  updated_asc: 'orderBy: updatedAt',
  created_desc: 'orderBy: createdAt',
  created_asc: 'orderBy: createdAt',
  priority: 'sort: [{ priority: { order: Ascending } }]',
} as const

/** A fixed search document; only the order enum comes from this map, never from the model. */
export function searchIssuesQuery(orderBy?: keyof typeof SEARCH_ORDER): string {
  const order = orderBy ? `, ${SEARCH_ORDER[orderBy]}` : ''

  return `
  query LinearSearchIssues($filter: IssueFilter, $first: Int!, $after: String) {
    issues(filter: $filter, first: $first, after: $after${order}) {
      nodes { ${ISSUE_FIELDS} }
      pageInfo { hasNextPage endCursor }
    }
  }
`
}

export const SEARCH_ISSUES_TEXT_QUERY = `
  query LinearSearchIssuesText($term: String!, $first: Int!, $after: String) {
    searchIssues(term: $term, first: $first, after: $after) {
      nodes { ${ISSUE_FIELDS} }
      pageInfo { hasNextPage endCursor }
    }
  }
`

export const GET_ISSUE_QUERY = `
  query LinearGetIssue($id: String!) {
    issue(id: $id) {
      id identifier title description url priority priorityLabel estimate dueDate createdAt updatedAt
      state { id name type }
      assignee { id name }
      team { id name key }
      labels(first: 50) { nodes { id name color } }
      cycle { id name number startsAt endsAt }
      project { id name state progress }
      parent { id identifier title state { name type } }
      children(first: 50) { nodes { id identifier title state { name type } } }
      relations(first: 50) {
        nodes { id type relatedIssue { id identifier title state { name type } } }
      }
      attachments(first: 50) { nodes { id title url } }
    }
  }
`

export const LIST_COMMENTS_QUERY = `
  query LinearListComments($id: String!, $first: Int!, $after: String) {
    issue(id: $id) {
      id identifier
      comments(first: $first, after: $after) {
        nodes { id body createdAt updatedAt user { id name } }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`

export const MY_ISSUES_QUERY = `
  query LinearMyIssues($first: Int!, $after: String) {
    viewer {
      id name
      assignedIssues(first: $first, after: $after) {
        nodes { ${ISSUE_FIELDS} }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`

export const TEAM_CONTEXT_QUERY = `
  query LinearTeamContext($id: String!) {
    team(id: $id) {
      id name key
      states(first: 50) { nodes { id name type position } }
      labels(first: 50) { nodes { id name color } }
      members(first: 50) { nodes { id name } }
    }
  }
`

const PROJECT_FIELDS = `
  id name description state progress startDate targetDate url health updatedAt
  projectMilestones(first: 50) { nodes { id name targetDate progress } }
`

export const LIST_PROJECTS_QUERY = `
  query LinearListProjects($first: Int!, $after: String) {
    projects(first: $first, after: $after) {
      nodes { ${PROJECT_FIELDS} }
      pageInfo { hasNextPage endCursor }
    }
  }
`

export const GET_PROJECT_QUERY = `
  query LinearGetProject($id: String!, $projectId: ID!) {
    project(id: $id) {
      ${PROJECT_FIELDS}
      lead { id name }
    }
    projectUpdates(first: 5, filter: { project: { id: { eq: $projectId } } }) {
      nodes { id body health createdAt url user { id name } }
    }
  }
`

const CYCLE_FIELDS = 'id name number startsAt endsAt completedAt progress'

export const TEAM_CYCLES_QUERY = `
  query LinearTeamCycles($id: String!, $first: Int!, $after: String) {
    team(id: $id) {
      id name key
      activeCycle { ${CYCLE_FIELDS} }
      cycles(first: $first, after: $after) {
        nodes { ${CYCLE_FIELDS} }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`

export const LIST_CYCLES_QUERY = `
  query LinearListCycles($first: Int!, $after: String) {
    cycles(first: $first, after: $after) {
      nodes { ${CYCLE_FIELDS} }
      pageInfo { hasNextPage endCursor }
    }
  }
`

export const RESOLVE_ISSUE_QUERY = `
  query LinearResolveIssue($id: String!) {
    issue(id: $id) { id identifier title url state { name type } }
  }
`
