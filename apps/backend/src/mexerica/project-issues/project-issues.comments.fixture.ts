// The fake Linear's comments and reactions.
import { conflict, missing, ok } from './project-issues.views.fixture'

import type { Answer } from './project-issues.views.fixture'

export const COMMENT_ANSWERS: Record<string, Answer> = {
  ProjectIssuesCommentCreate: (view, { input }) => {
    if (view.data.comments.has(input.id)) return conflict()
    const { id, body, issueId, parentId } = input
    const made = {
      id,
      body,
      issueId,
      userId: view.person.viewerId,
      ...(parentId ? { parentId } : {}),
      reactions: [],
    }

    view.data.comments.set(id, made)

    return { data: { commentCreate: { success: true, comment: view.comment(made) } } }
  },
  ProjectIssuesComment: (view, { id }) => {
    const found = view.data.comments.get(id)

    return found ? ok(view, { viewer: view.viewer, comment: view.comment(found) }) : missing()
  },
  ProjectIssuesCommentUpdate: (view, { id, input }) => {
    const found = view.data.comments.get(id)

    if (!found) return missing()
    found.body = input.body

    return { data: { commentUpdate: { success: true, comment: view.comment(found) } } }
  },
  ProjectIssuesReactionCreate: (view, { input }) => {
    const found = view.data.comments.get(input.commentId)

    if (!found) return missing()
    const { id, emoji } = input

    found.reactions.push({ id, emoji, userId: view.person.viewerId })

    return {
      data: { reactionCreate: { success: true, reaction: { id, emoji, user: view.viewer } } },
    }
  },
  ProjectIssuesReactionDelete: (view, { id }) => {
    for (const comment of view.data.comments.values())
      comment.reactions = comment.reactions.filter((each) => each.id !== id)

    return { data: { reactionDelete: { success: true } } }
  },
}
