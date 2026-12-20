export const TASK_ISSUE_QUERY = `
  query LinearTaskIssue($id: String!, $details: Boolean! = false) {
    viewer { id }
    organization { id }
    issue(id: $id) {
      id identifier url
      title @include(if: $details)
      description @include(if: $details)
      team { id }
      state { id name type }
      assignee { id }
    }
  }
`

export const TASK_STARTED_STATES_QUERY = `
  query LinearTaskStartedStates($team: String!) {
    team(id: $team) {
      states(first: 101, filter: { type: { eq: "started" } }) {
        nodes { id type position }
      }
    }
  }
`

export const TASK_START_ISSUE_MUTATION = `
  mutation LinearTaskStartIssue($id: String!, $input: IssueUpdateInput!) {
    issueUpdate(id: $id, input: $input) { success }
  }
`
