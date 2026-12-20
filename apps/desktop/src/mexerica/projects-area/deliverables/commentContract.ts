// Comments held to a passage of a deliverable (MEP-1306): the operations and the requests they
// make. Each value is checked before it leaves the app.
import {
  ANCHOR_LIMITS,
  COMMENT_LIMITS,
  isAnchorable,
} from '../../../../../../packages/comment-anchor/src/anchor.ts'

import type { CommentAnchor } from '../../../../../../packages/comment-anchor/src/anchor.ts'

export const COMMENT_STATUSES = ['open', 'resolved'] as const
export type CommentStatus = (typeof COMMENT_STATUSES)[number]
export { COMMENT_LIMITS }

export type DeliverableCommentsOperation =
  | { kind: 'deliverableComments'; projectId: string; deliverableId: string; after?: number }
  | {
      kind: 'createDeliverableComment'
      projectId: string
      deliverableId: string
      anchor: CommentAnchor
      body: string
    }
  | {
      kind: 'replyDeliverableComment'
      projectId: string
      deliverableId: string
      commentId: string
      body: string
    }
  | {
      kind: 'setDeliverableCommentStatus'
      projectId: string
      deliverableId: string
      commentId: string
      status: CommentStatus
    }

const fail = (message: string): never => {
  throw new Error(message)
}

const bodyValue = (value: unknown): string => {
  const body = typeof value === 'string' ? value.trim() : ''

  return body && body.length <= COMMENT_LIMITS.body ? body : fail('Invalid comment')
}

const contextValue = (value: unknown): string =>
  value === undefined
    ? ''
    : typeof value === 'string' && value.length <= ANCHOR_LIMITS.context
      ? value
      : fail('Invalid passage')

const anchorValue = (value: unknown): CommentAnchor => {
  const anchor = value as Partial<CommentAnchor> | null | undefined
  const quote = anchor?.quote

  if (
    typeof quote !== 'string' ||
    quote.length === 0 ||
    quote.length > ANCHOR_LIMITS.quote ||
    !isAnchorable(quote)
  )
    throw new Error('Invalid passage')

  return { quote, prefix: contextValue(anchor?.prefix), suffix: contextValue(anchor?.suffix) }
}

const afterValue = (value: unknown): number =>
  value === undefined
    ? 0
    : Number.isSafeInteger(value) && (value as number) >= 0
      ? (value as number)
      : fail('Invalid page')

const commentStatusValue = (value: unknown): CommentStatus =>
  value === 'open' || value === 'resolved' ? value : fail('Invalid status')

/** The request for one comment operation, under the deliverable's `comments` path. */
export function commentRequest(
  path: string,
  op: DeliverableCommentsOperation,
  uuid: (value: unknown) => string,
): { method: 'GET' | 'POST' | 'PATCH'; path: string; body?: unknown } {
  switch (op.kind) {
    case 'deliverableComments': {
      const after = afterValue(op.after)

      return { method: 'GET', path: after > 0 ? `${path}?after=${String(after)}` : path }
    }
    case 'createDeliverableComment':
      return { method: 'POST', path, body: { ...anchorValue(op.anchor), body: bodyValue(op.body) } }
    case 'replyDeliverableComment':
      return {
        method: 'POST',
        path: `${path}/${uuid(op.commentId)}/replies`,
        body: { body: bodyValue(op.body) },
      }
    case 'setDeliverableCommentStatus':
      return {
        method: 'PATCH',
        path: `${path}/${uuid(op.commentId)}`,
        body: { status: commentStatusValue(op.status) },
      }
  }
  throw new Error('Invalid deliverables request')
}
