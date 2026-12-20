// What the comment routes and the Bot's tool do (MEP-1306), apart from Hono. Reading follows the
// project (canSeeProject); commenting, replying, resolving and reopening are for whoever may
// create a deliverable there, so a viewer only reads. An unseen project is a 404.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import {
  foldText,
  locateIn,
  markdownText,
} from '../../../../../../../packages/comment-anchor/src/anchor.ts'
import { canSeeProject } from '../../access'
import { canCreateDeliverable } from '../access'

import { COMMENT_LIMITS, COMMENT_PAGE } from './schema'

import type { ProjectActor } from '../../service'
import type { ProjectStore } from '../../store'
import type { DeliverableBot } from '../service'
import type { DeliverableDoc } from '../schema'
import type { DeliverableStore } from '../store'
import type { FoldedText } from '../../../../../../../packages/comment-anchor/src/anchor.ts'
import type {
  CommentAuthor,
  CommentStatus,
  CreateComment,
  DeliverableCommentDoc,
  ListComments,
} from './schema'
import type { CommentStore, ListedComment } from './store'

export type CommentDeps = {
  projects: ProjectStore
  deliverables: DeliverableStore
  comments: CommentStore
  now: () => Date
}

const projectNotFound = () => new AppError(404, 'project_not_found', 'Project not found')
const deliverableNotFound = () =>
  new AppError(404, 'deliverable_not_found', 'Deliverable not found')
const notFound = () => new AppError(404, 'comment_not_found', 'Comment not found')
const forbidden = () => new AppError(403, 'forbidden', 'Not allowed in this project')

async function target(deps: CommentDeps, actor: ProjectActor, projectId: string, id: string) {
  const project = await deps.projects.get(actor.teamId, projectId)

  if (!project || !canSeeProject(project, actor.userId)) throw projectNotFound()
  const deliverable = await deps.deliverables.get(actor.teamId, projectId, id)

  if (!deliverable) throw deliverableNotFound()

  return { deliverable, canComment: canCreateDeliverable(project, actor.userId, actor.role) }
}

const author = (actor: ProjectActor, bot?: DeliverableBot): CommentAuthor =>
  bot ? { by: 'bot', userId: actor.userId, ...bot } : { by: 'person', userId: actor.userId }

/** The deliverable's text as it reads, folded once per request for every comment. */
export const readText = (deliverable: Pick<DeliverableDoc, 'content'>) =>
  foldText(markdownText(deliverable.content))

/** A comment as it is answered; `detached` when its passage is no longer in the text. */
export function commentView(doc: ListedComment, text: FoldedText) {
  return {
    id: doc._id,
    deliverableId: doc.deliverableId,
    number: doc.number,
    anchor: doc.anchor,
    body: doc.body,
    author: doc.author,
    replies: doc.replies.map((reply) => ({ ...reply, createdAt: reply.createdAt.toISOString() })),
    status: doc.status,
    resolvedBy: doc.resolvedBy,
    resolvedAt: doc.resolvedAt?.toISOString() ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    detached: locateIn(text, doc.anchor) === null,
    ...(doc.replyCount && doc.replyCount > doc.replies.length
      ? { repliesOmitted: doc.replyCount - doc.replies.length }
      : {}),
  }
}

export type CommentView = ReturnType<typeof commentView>

export async function listComments(
  deps: CommentDeps,
  actor: ProjectActor,
  projectId: string,
  deliverableId: string,
  query: ListComments & { replies?: number } = {},
) {
  const { deliverable, canComment } = await target(deps, actor, projectId, deliverableId)
  const rows = await deps.comments.list(actor.teamId, projectId, deliverableId, {
    ...query,
    limit: COMMENT_PAGE.count,
  })
  const page = withinChars(rows)
  const text = readText(deliverable)
  const last = page.at(-1)
  const more = page.length < rows.length || rows.length === COMMENT_PAGE.count

  return {
    items: page.map((row) => commentView(row, text)),
    canComment,
    /** Pass as `after` for the next page; null on the last one. */
    next: more && last ? last.number : null,
  }
}

/** The characters a comment adds to an answer. */
export const commentChars = (
  doc: Pick<DeliverableCommentDoc, 'anchor' | 'body'> & { replies: readonly { body: string }[] },
) =>
  doc.anchor.quote.length +
  doc.anchor.prefix.length +
  doc.anchor.suffix.length +
  doc.body.length +
  doc.replies.reduce((sum, reply) => sum + reply.body.length, 0)

/** The first rows that fit in one page; the first always does. */
function withinChars(rows: DeliverableCommentDoc[]) {
  let used = 0

  return rows.filter((row, index) => {
    used += commentChars(row)

    return index === 0 || used <= COMMENT_PAGE.chars
  })
}

async function writable(
  deps: CommentDeps,
  actor: ProjectActor,
  projectId: string,
  deliverableId: string,
) {
  const found = await target(deps, actor, projectId, deliverableId)

  if (!found.canComment) throw forbidden()

  return found.deliverable
}

export async function createComment(
  deps: CommentDeps,
  actor: ProjectActor,
  projectId: string,
  deliverableId: string,
  input: CreateComment,
  bot?: DeliverableBot,
) {
  const deliverable = await writable(deps, actor, projectId, deliverableId)

  for (let attempt = 1; ; attempt += 1) {
    const count = await deps.comments.count(actor.teamId, projectId, deliverableId)

    if (count >= COMMENT_LIMITS.perDeliverable)
      throw new AppError(
        409,
        'deliverable_comments_full',
        `A deliverable keeps up to ${String(COMMENT_LIMITS.perDeliverable)} comments`,
      )
    const now = deps.now()
    const doc: DeliverableCommentDoc = {
      _id: randomUUID(),
      teamId: actor.teamId,
      projectId,
      deliverableId,
      number: count + 1,
      anchor: { quote: input.quote, prefix: input.prefix, suffix: input.suffix },
      body: input.body,
      author: author(actor, bot),
      replies: [],
      status: 'open',
      resolvedBy: null,
      resolvedAt: null,
      createdAt: now,
      updatedAt: now,
    }

    try {
      await deps.comments.insert(doc)

      return commentView(doc, readText(deliverable))
    } catch (error) {
      if (!isDuplicate(error) || attempt >= NUMBER_ATTEMPTS) throw error
    }
  }
}

/** Two comments made at once may take the same number; the second tries again. */
const NUMBER_ATTEMPTS = 5

const isDuplicate = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

async function existing(
  deps: CommentDeps,
  actor: ProjectActor,
  projectId: string,
  deliverableId: string,
  commentId: string,
) {
  const deliverable = await writable(deps, actor, projectId, deliverableId)

  const doc = await deps.comments.get(actor.teamId, projectId, commentId)

  if (doc?.deliverableId !== deliverableId) throw notFound()

  return deliverable
}

export async function replyToComment(
  deps: CommentDeps,
  actor: ProjectActor,
  projectId: string,
  deliverableId: string,
  commentId: string,
  body: string,
  bot?: DeliverableBot,
) {
  const deliverable = await existing(deps, actor, projectId, deliverableId, commentId)
  const saved = await deps.comments.reply(actor.teamId, projectId, commentId, {
    id: randomUUID(),
    body,
    author: author(actor, bot),
    createdAt: deps.now(),
  })

  if (!saved)
    throw new AppError(
      409,
      'comment_thread_full',
      `A comment keeps up to ${String(COMMENT_LIMITS.replies)} replies`,
    )

  return commentView(saved, readText(deliverable))
}

export async function setCommentStatus(
  deps: CommentDeps,
  actor: ProjectActor,
  projectId: string,
  deliverableId: string,
  commentId: string,
  status: CommentStatus,
) {
  const deliverable = await existing(deps, actor, projectId, deliverableId, commentId)
  const saved = await deps.comments.setStatus(
    actor.teamId,
    projectId,
    commentId,
    status,
    actor.userId,
    deps.now(),
  )

  if (!saved) throw notFound()

  return commentView(saved, readText(deliverable))
}
