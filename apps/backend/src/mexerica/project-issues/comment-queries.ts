// Documents about comments and reactions.
export const COMMENT_FIELDS = `
  id body url createdAt updatedAt parent { id } user { id name avatarUrl }
  reactions { id emoji user { id name } }
`

export const COMMENT_QUERY = `
  query ProjectIssuesComment($id: String!) {
    organization { id }
    viewer { id }
    comment(id: $id) { ${COMMENT_FIELDS} issue { id } }
  }
`

export const CREATE_COMMENT_MUTATION = `
  mutation ProjectIssuesCommentCreate($input: CommentCreateInput!) {
    commentCreate(input: $input) { success comment { ${COMMENT_FIELDS} } }
  }
`

export const UPDATE_COMMENT_MUTATION = `
  mutation ProjectIssuesCommentUpdate($id: String!, $input: CommentUpdateInput!) {
    commentUpdate(id: $id, input: $input) { success comment { ${COMMENT_FIELDS} } }
  }
`

export const CREATE_REACTION_MUTATION = `
  mutation ProjectIssuesReactionCreate($input: ReactionCreateInput!) {
    reactionCreate(input: $input) { success reaction { id emoji user { id name } } }
  }
`

export const DELETE_REACTION_MUTATION = `
  mutation ProjectIssuesReactionDelete($id: String!) {
    reactionDelete(id: $id) { success }
  }
`
