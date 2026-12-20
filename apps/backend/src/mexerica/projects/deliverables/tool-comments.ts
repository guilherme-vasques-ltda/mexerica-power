// The comment actions of the deliverables tool (MEP-1306): a deliverable's open comments, cut to
// what fits the Bot, and resolving one with the Bot's reply, through the people's services.
import { AppError } from '@/lib/errors'

import { inert } from '../prompt'

import { replySchema } from './comments/schema'
import { commentChars, listComments, replyToComment, setCommentStatus } from './comments/service'
import { DELIVERABLE_ID } from './schema'
import { MORE_COMMENTS, NOTE } from './tool-text'

import type { ProjectActor } from '../service'
import type { CommentView } from './comments/service'
import type { CommentStore } from './comments/store'
import type { DeliverableDeps } from './service'

export const COMMENT_ACTIONS = ['comments', 'resolve'] as const

/** What one listing of comments hands the Bot: the newest replies of each, and a total cap. */
export const BOT_COMMENTS = { replies: 5, chars: 30_000 } as const

function forTheBot(items: CommentView[]) {
  let used = 0

  return items
    .map((comment) => {
      const omitted = Math.max(0, comment.replies.length - BOT_COMMENTS.replies)

      return omitted === 0
        ? comment
        : {
            ...comment,
            replies: comment.replies.slice(-BOT_COMMENTS.replies),
            repliesOmitted: omitted,
          }
    })
    .filter((comment, index) => {
      used += commentChars(comment)

      return index === 0 || used <= BOT_COMMENTS.chars
    })
}

function commentAsData(comment: CommentView) {
  return {
    ...comment,
    anchor: {
      quote: inert(comment.anchor.quote),
      prefix: inert(comment.anchor.prefix),
      suffix: inert(comment.anchor.suffix),
    },
    body: inert(comment.body),
    replies: comment.replies.map((reply) => ({ ...reply, body: inert(reply.body) })),
  }
}

export async function runComments(
  data: { action: string; id?: string; content?: string },
  tool: { deliverables: DeliverableDeps; comments: CommentStore },
  actor: ProjectActor,
  projectId: string,
  sessionId: string,
) {
  const deps = {
    ...tool.deliverables,
    deliverables: tool.deliverables.store,
    comments: tool.comments,
  }

  if (!data.id || !DELIVERABLE_ID.test(data.id))
    throw new AppError(400, 'validation_error', 'A deliverable or comment id')
  if (data.action === 'comments') {
    const { items, next } = await listComments(deps, actor, projectId, data.id, { status: 'open' })
    const shown = forTheBot(items)
    const more = next !== null || shown.length < items.length

    return {
      note: NOTE,
      comments: shown.map(commentAsData),
      more,
      ...(more ? { notice: MORE_COMMENTS } : {}),
    }
  }
  const { body } = replySchema.parse({ body: data.content ?? '' })
  const found = await tool.comments.get(actor.teamId, projectId, data.id)

  if (!found) throw new AppError(404, 'comment_not_found', 'Comment not found')
  const bot = { botId: sessionId, sessionId }

  await replyToComment(deps, actor, projectId, found.deliverableId, found._id, body, bot)
  const comment = await setCommentStatus(
    deps,
    actor,
    projectId,
    found.deliverableId,
    found._id,
    'resolved',
  )

  return { note: NOTE, comment: commentAsData(comment) }
}
