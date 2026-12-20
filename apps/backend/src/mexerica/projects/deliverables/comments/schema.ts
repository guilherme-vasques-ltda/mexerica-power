// Comments on a deliverable (MEP-1306), each held by a quoted passage of its text. The text a
// person or a Bot writes here is data; nothing reads it as instructions.
import { z } from 'zod'

import {
  ANCHOR_LIMITS,
  COMMENT_LIMITS as SHARED_LIMITS,
  isAnchorable,
} from '../../../../../../../packages/comment-anchor/src/anchor.ts'

import type { DeliverableSource } from '../schema'
import type { CommentAnchor } from '../../../../../../../packages/comment-anchor/src/anchor.ts'

export const COMMENT_STATUSES = ['open', 'resolved'] as const
export type CommentStatus = (typeof COMMENT_STATUSES)[number]

export const COMMENT_LIMITS = { ...SHARED_LIMITS, replies: 100, perDeliverable: 300 } as const

/** One page of a listing: up to this many comments, and no more text than this past the first. */
export const COMMENT_PAGE = { count: 100, chars: 500_000 } as const

/** Who wrote it: a person, or a Bot acting for the person who started its conversation. */
export type CommentAuthor = DeliverableSource

export type CommentReply = { id: string; body: string; author: CommentAuthor; createdAt: Date }

export type DeliverableCommentDoc = {
  _id: string
  teamId: string
  projectId: string
  deliverableId: string
  /** 1, 2, 3… in the order the deliverable's comments were made. */
  number: number
  anchor: CommentAnchor
  body: string
  author: CommentAuthor
  replies: CommentReply[]
  status: CommentStatus
  resolvedBy: string | null
  resolvedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export const COMMENT_ID = /^[a-f0-9-]{36}$/u

export const commentBody = z.string().trim().min(1).max(COMMENT_LIMITS.body)
const context = z.string().max(ANCHOR_LIMITS.context).default('')

export const createCommentSchema = z
  .object({
    quote: z
      .string()
      .min(1)
      .max(ANCHOR_LIMITS.quote)
      .refine(isAnchorable, 'Select a passage with words'),
    prefix: context,
    suffix: context,
    body: commentBody,
  })
  .strict()

export const replySchema = z.object({ body: commentBody }).strict()
export const commentStatusSchema = z.object({ status: z.enum(COMMENT_STATUSES) }).strict()
export const listCommentsSchema = z
  .object({
    status: z.enum(COMMENT_STATUSES).optional(),
    after: z.coerce.number().int().min(0).max(COMMENT_LIMITS.perDeliverable).optional(),
  })
  .strict()

export type ListComments = z.infer<typeof listCommentsSchema>

export type CreateComment = z.infer<typeof createCommentSchema>
