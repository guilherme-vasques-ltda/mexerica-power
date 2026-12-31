// GraphQL documents of the automatic updates; values travel only as variables.
const STATE = 'id type position'

export const SYNC_ISSUE_QUERY = `
  query ProjectIssuesSyncIssue($id: String!) {
    organization { id }
    viewer { id }
    issue(id: $id) {
      id url
      state { ${STATE} }
      assignee { id }
      project { id }
      children(first: 50) { nodes { state { type } } pageInfo { hasNextPage } }
      team {
        id visibility
        states(first: 50) { nodes { ${STATE} } }
        gitAutomationStates(first: 50) {
          nodes { event state { ${STATE} } targetBranch { id } }
        }
      }
    }
  }
`

export const ATTACH_URL_MUTATION = `
  mutation ProjectIssuesAttach($issueId: String!, $url: String!, $id: String) {
    attachmentLinkURL(issueId: $issueId, url: $url, id: $id) { success }
  }
`

export const VISIBLE_ISSUES_QUERY = `
  query ProjectIssuesVisible($filter: IssueFilter) {
    organization { id }
    issues(first: 50, filter: $filter) { nodes { id team { id visibility } project { id } } }
  }
`
