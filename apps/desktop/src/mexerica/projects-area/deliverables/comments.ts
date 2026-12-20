// Comments held by a passage of a deliverable (MEP-1306), as the server sends them and as the app
// calls them through the same project bridge the deliverables use. Unknown fields are dropped.
import { getAgentLocale } from '../../../components/agent/panel/textUtils.ts'
import { parseAtlasError } from '../../../api/errors.ts'
import { t } from '../../../i18n/index.ts'

import { DeliverablesError } from './client.ts'

import type { CommentAnchor } from '../../../../../../packages/comment-anchor/src/anchor.ts'
import type { ProjectOperation, ProjectResponse } from '../../projects/contract.ts'
import type { CommentStatus, DeliverableCommentsOperation, DeliverableSource } from './contract.ts'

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

type Bridge = { mexericaProjects(team: string, op: ProjectOperation): Promise<ProjectResponse> }

function bridge(): Bridge {
  const api = window.api as Bridge | undefined

  if (!api || typeof api.mexericaProjects !== 'function')
    throw new DeliverablesError('Projects unavailable', 0)

  return api
}

async function request(teamId: string, op: DeliverableCommentsOperation): Promise<unknown> {
  const response = await bridge().mexericaProjects(teamId, op as ProjectOperation)

  if (!response.ok) {
    const parsed = parseAtlasError(new Error(response.message))

    throw new DeliverablesError(response.message, response.status, parsed.code)
  }

  return response.value
}

function parseAuthor(value: unknown): DeliverableSource | null {
  const source = value as Partial<DeliverableSource> | null

  if (!source || (source.by !== 'person' && source.by !== 'bot')) return null
  if (typeof source.userId !== 'string') return null

  return {
    by: source.by,
    userId: source.userId,
    ...(typeof source.botId === 'string' ? { botId: source.botId } : {}),
    ...(typeof source.sessionId === 'string' ? { sessionId: source.sessionId } : {}),
  }
}

function parseReply(value: unknown): CommentReply | null {
  const reply = value as Partial<CommentReply> | null
  const author = parseAuthor(reply?.author)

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
  const author = parseAuthor(c?.author)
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

  if (!item) throw new DeliverablesError('Unexpected comment answer', 0)

  return item
}

/** Whether this server keeps comments on deliverables; an older one says no. */
export async function deliverableCommentsEnabled(teamId: string): Promise<boolean> {
  try {
    const response = await bridge().mexericaProjects(teamId, { kind: 'capabilities' })

    if (!response.ok) return false
    const value = response.value as { deliverables?: unknown; deliverableComments?: unknown } | null

    return value?.deliverables === 1 && value.deliverableComments === 1
  } catch {
    return false
  }
}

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

/** The title as one short plain line: no quotes or line breaks that could end the quoted name. */
export const plainTitle = (title: string) => {
  const plain = title
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}"'`«»‹›“”„‟‘’‚‛]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return Array.from(new Intl.Segmenter().segment(plain), (part) => part.segment)
    .slice(0, 80)
    .join('')
    .trim()
}

/** The short request the conversation's Bot receives: where the comments are, not their text,
 *  which the Bot reads from the deliverables tool as data. */
export const commentsRequest = (title: string, open: number) =>
  t(
    'Review the open comments ({count}) on the deliverable "{title}" in the project\'s Deliverables area. Edit the text or reply to each one, then mark it resolved.',
    { count: String(open), title: plainTitle(title) },
  )

/** Sends the request as the person's own message in the conversation, as the chat does. */
export async function sendCommentsToBot(
  teamId: string,
  sessionId: string,
  title: string,
  open: number,
): Promise<void> {
  const api =
    typeof window === 'undefined'
      ? undefined
      : (window.api as { agentStart?: (args: unknown) => Promise<void> } | undefined)

  if (!api || typeof api.agentStart !== 'function') throw new Error('Chat unavailable')

  await api.agentStart({
    streamId: crypto.randomUUID(),
    sessionId,
    teamId,
    locale: getAgentLocale(),
    messages: [
      {
        id: crypto.randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text: commentsRequest(title, open) }],
      },
    ],
  })
}
