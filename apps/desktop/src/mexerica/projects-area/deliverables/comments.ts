// Comments held by a passage of a deliverable (MEP-1306), as the server sends them and as the app
// calls them through the same project bridge the deliverables use. Unknown fields are dropped.
import { t } from '../../../i18n/index.ts'
import { ProjectBridgeError, projectRequest as request, projectsOffer } from '../project-bridge.ts'

import { parseSource } from './parse.ts'
import { sendToBot } from './summary.ts'

import type { CommentAnchor } from '../../../../../../packages/comment-anchor/src/anchor.ts'
import type { CommentStatus, DeliverableSource } from './contract.ts'

export type CommentReply = {
  id: string
  body: string
  author: DeliverableSource
  createdAt: string
}

export type DeliverableComment = {
  id: string
  number: number
  anchor: CommentAnchor
  body: string
  author: DeliverableSource
  replies: CommentReply[]
  status: CommentStatus
  createdAt: string
  /** The passage is no longer in the text. */
  detached: boolean
}

export type CommentList = { items: DeliverableComment[]; canComment: boolean }

/** One page of the list; `next` is where the following page starts, null on the last one. */
export type CommentPage = CommentList & { next: number | null }

/** At most this many pages are read for one deliverable. */
const MAX_PAGES = 10

function parseReply(value: unknown): CommentReply | null {
  const reply = value as Partial<CommentReply> | null
  const author = parseSource(reply?.author)

  if (!reply || !author || typeof reply.id !== 'string' || typeof reply.body !== 'string')
    return null

  return {
    id: reply.id,
    body: reply.body,
    author,
    createdAt: typeof reply.createdAt === 'string' ? reply.createdAt : '',
  }
}

/** One comment as the server sent it, or null when it does not fit. */
export function parseComment(value: unknown): DeliverableComment | null {
  const c = value as Partial<DeliverableComment> | null
  const author = parseSource(c?.author)
  const anchor = c?.anchor as Partial<CommentAnchor> | undefined

  if (
    !c ||
    !author ||
    typeof c.id !== 'string' ||
    typeof c.number !== 'number' ||
    typeof c.body !== 'string' ||
    typeof anchor?.quote !== 'string' ||
    (c.status !== 'open' && c.status !== 'resolved')
  )
    return null

  return {
    id: c.id,
    number: c.number,
    anchor: {
      quote: anchor.quote,
      prefix: typeof anchor.prefix === 'string' ? anchor.prefix : '',
      suffix: typeof anchor.suffix === 'string' ? anchor.suffix : '',
    },
    body: c.body,
    author,
    replies: (Array.isArray(c.replies) ? c.replies : []).flatMap((reply: unknown) => {
      const parsed = parseReply(reply)

      return parsed ? [parsed] : []
    }),
    status: c.status,
    createdAt: typeof c.createdAt === 'string' ? c.createdAt : '',
    detached: c.detached === true,
  }
}

/** The list a server sent; nobody may comment unless it says so. */
export function parseCommentList(value: unknown): CommentPage {
  const answer = value as { items?: unknown; canComment?: unknown; next?: unknown } | null
  const next = answer?.next

  return {
    items: (Array.isArray(answer?.items) ? answer.items : []).flatMap((item: unknown) => {
      const parsed = parseComment(item)

      return parsed ? [parsed] : []
    }),
    canComment: answer?.canComment === true,
    next: Number.isSafeInteger(next) && (next as number) > 0 ? (next as number) : null,
  }
}

const parseAnswer = (value: unknown): DeliverableComment => {
  const item = parseComment((value as { item?: unknown } | null)?.item)

  if (!item) throw new ProjectBridgeError('Unexpected comment answer', 0)

  return item
}

/** Whether this server keeps comments on deliverables; an older one says no. */
export const deliverableCommentsEnabled = (teamId: string) =>
  projectsOffer(teamId, 'deliverables', 'deliverableComments')

export async function listComments(
  teamId: string,
  projectId: string,
  deliverableId: string,
): Promise<CommentList> {
  const read = async (after?: number) =>
    parseCommentList(
      await request(teamId, { kind: 'deliverableComments', projectId, deliverableId, after }),
    )
  const first = await read()
  const items = [...first.items]
  let next = first.next

  for (let page = 1; next !== null && page < MAX_PAGES; page += 1) {
    const more = await read(next)

    items.push(...more.items)
    next = more.next !== null && more.next > next ? more.next : null
  }

  return { items, canComment: first.canComment }
}

export async function createComment(
  teamId: string,
  projectId: string,
  deliverableId: string,
  anchor: CommentAnchor,
  body: string,
): Promise<DeliverableComment> {
  return parseAnswer(
    await request(teamId, {
      kind: 'createDeliverableComment',
      projectId,
      deliverableId,
      anchor,
      body,
    }),
  )
}

export async function replyToComment(
  teamId: string,
  projectId: string,
  deliverableId: string,
  commentId: string,
  body: string,
): Promise<DeliverableComment> {
  return parseAnswer(
    await request(teamId, {
      kind: 'replyDeliverableComment',
      projectId,
      deliverableId,
      commentId,
      body,
    }),
  )
}

export async function setCommentStatus(
  teamId: string,
  projectId: string,
  deliverableId: string,
  commentId: string,
  status: CommentStatus,
): Promise<DeliverableComment> {
  return parseAnswer(
    await request(teamId, {
      kind: 'setDeliverableCommentStatus',
      projectId,
      deliverableId,
      commentId,
      status,
    }),
  )
}

/** The short request the conversation's Bot receives: the deliverable's id and the count, never
 *  a title or comment text, which the Bot reads from the deliverables tool as data. */
export const commentsRequest = (deliverableId: string, open: number) =>
  t(
    "Review the open comments ({count}) on the deliverable {id} in the project's Deliverables area. Edit the text or reply to each one, then mark it resolved.",
    { count: String(open), id: deliverableId },
  )

/** Sends the request as the person's own message in the conversation, as the chat does. */
export async function sendCommentsToBot(
  teamId: string,
  sessionId: string,
  deliverableId: string,
  open: number,
): Promise<void> {
  await sendToBot(teamId, sessionId, commentsRequest(deliverableId, open))
}
