// Fixed GraphQL documents for the native Linear write tools. Inputs are validated by zod and
// no model-supplied GraphQL text ever reaches Linear.
const ISSUE_WRITE_FIELDS = `
  id identifier title url priority priorityLabel
  state { id name type }
  assignee { id name }
  team { id name key }
  project { id name }
  cycle { id name number }
  labels { nodes { id name } }
`

export const TEAM_ID_QUERY = `
  query LinearTeamId($id: String!) { team(id: $id) { id name key } }
`

export const ISSUE_WRITE_CONTEXT_QUERY = `
  query LinearIssueWriteContext($id: String!) {
    issue(id: $id) {
      id identifier title url team { id name key }
      state { id name type }
      labels { nodes { id name } }
    }
  }
`

export const TEAM_STATES_QUERY = `
  query LinearTeamStates($team: ID) {
    workflowStates(filter: { team: { id: { eq: $team } } }) {
      nodes { id name type position }
    }
  }
`

export const TEAM_LABELS_QUERY = `
  query LinearTeamLabels($team: String!) {
    team(id: $team) { labels(first: 50) { nodes { id name } } }
  }
`

export const ISSUE_BY_ID_QUERY = `
  query LinearIssueById($id: String!) { issue(id: $id) { ${ISSUE_WRITE_FIELDS} } }
`

export const COMMENT_BY_ID_QUERY = `
  query LinearCommentById($id: String!) {
    comment(id: $id) { id body url createdAt }
  }
`

export const LABEL_BY_ID_QUERY = `
  query LinearIssueLabelById($id: String!) {
    issueLabel(id: $id) { id name color }
  }
`

export const PROJECT_UPDATE_BY_ID_QUERY = `
  query LinearProjectUpdateById($id: String!) {
    projectUpdate(id: $id) { id body health url createdAt }
  }
`

export const ISSUE_RELATION_BY_ID_QUERY = `
  query LinearIssueRelationById($id: String!) {
    issueRelation(id: $id) { id type relatedIssue { id identifier title } }
  }
`

export const ISSUE_CREATE_MUTATION = `
  mutation LinearIssueCreate($input: IssueCreateInput!) {
    issueCreate(input: $input) { success issue { ${ISSUE_WRITE_FIELDS} } }
  }
`

export const ISSUE_LABEL_CREATE_MUTATION = `
  mutation LinearIssueLabelCreate($input: IssueLabelCreateInput!) {
    issueLabelCreate(input: $input) { success issueLabel { id name color } }
  }
`

export const PROJECT_UPDATE_CREATE_MUTATION = `
  mutation LinearProjectUpdateCreate($input: ProjectUpdateCreateInput!) {
    projectUpdateCreate(input: $input) {
      success projectUpdate { id body health url createdAt }
    }
  }
`

export const COMMENT_CREATE_MUTATION = `
  mutation LinearCommentCreate($input: CommentCreateInput!) {
    commentCreate(input: $input) { success comment { id body url createdAt } }
  }
`

export const ISSUE_UPDATE_MUTATION = `
  mutation LinearIssueUpdate($id: String!, $input: IssueUpdateInput!) {
    issueUpdate(id: $id, input: $input) { success issue { ${ISSUE_WRITE_FIELDS} } }
  }
`

export const ISSUE_ADD_LABEL_MUTATION = `
  mutation LinearIssueAddLabel($id: String!, $labelId: String!) {
    issueAddLabel(id: $id, labelId: $labelId) { success issue { ${ISSUE_WRITE_FIELDS} } }
  }
`

export const ISSUE_REMOVE_LABEL_MUTATION = `
  mutation LinearIssueRemoveLabel($id: String!, $labelId: String!) {
    issueRemoveLabel(id: $id, labelId: $labelId) { success issue { ${ISSUE_WRITE_FIELDS} } }
  }
`

const ATTACHMENT_FIELDS = 'success attachment { id title url }'

export const ATTACHMENT_GITHUB_PR_MUTATION = `
  mutation LinearLinkGitHubPR($issueId: String!, $url: String!, $title: String) {
    attachmentLinkGitHubPR(issueId: $issueId, url: $url, title: $title) { ${ATTACHMENT_FIELDS} }
  }
`

export const ATTACHMENT_GITLAB_MR_MUTATION = `
  mutation LinearLinkGitLabMR(
    $issueId: String!
    $url: String!
    $title: String
    $number: Float!
    $projectPathWithNamespace: String!
  ) {
    attachmentLinkGitLabMR(
      issueId: $issueId
      url: $url
      title: $title
      number: $number
      projectPathWithNamespace: $projectPathWithNamespace
    ) { ${ATTACHMENT_FIELDS} }
  }
`

export const ATTACHMENT_URL_MUTATION = `
  mutation LinearLinkURL($issueId: String!, $url: String!, $title: String) {
    attachmentLinkURL(issueId: $issueId, url: $url, title: $title) { ${ATTACHMENT_FIELDS} }
  }
`

export const ISSUE_RELATION_CREATE_MUTATION = `
  mutation LinearIssueRelationCreate($input: IssueRelationCreateInput!) {
    issueRelationCreate(input: $input) {
      success issueRelation { id type relatedIssue { id identifier title } }
    }
  }
`
