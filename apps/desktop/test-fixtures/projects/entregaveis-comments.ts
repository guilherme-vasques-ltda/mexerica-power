// Comments for the Entregáveis preview (MEP-1306): fictional, kept in memory, nothing is sent.
import { PLAN_ID, author, comments, items } from './entregaveis-data'

import type { DeliverablesOperation } from '../../src/mexerica/projects-area/deliverables/contract'

/** The answer to a comment operation, or nothing when the operation is not about comments. */
export function commentAnswer(op: DeliverablesOperation, screen: string) {
  if (op.kind === 'deliverableComments') {
    const text = items.find((entry) => entry.id === op.deliverableId)?.content ?? ''

    return {
      ok: true,
      value: {
        items:
          op.deliverableId === PLAN_ID
            ? comments.map((entry) => ({
                ...entry,
                detached: !text.includes(entry.anchor.quote),
              }))
            : [],
        canComment: screen !== 'readonly' && screen !== 'viewer',
      },
    }
  }
  if (op.kind === 'createDeliverableComment') {
    const created = {
      id: `40000000-0000-4000-8000-${String(comments.length + 1).padStart(12, '0')}`,
      number: comments.length + 1,
      anchor: op.anchor,
      body: op.body,
      author: author('demo'),
      replies: [],
      status: 'open' as const,
      createdAt: new Date().toISOString(),
      detached: false,
    }

    comments.push(created)

    return { ok: true, value: { item: created } }
  }
  if (op.kind === 'setDeliverableCommentStatus' || op.kind === 'replyDeliverableComment') {
    const found = comments.find((entry) => entry.id === op.commentId)

    if (!found)
      return {
        ok: false,
        status: 404,
        message: `__ATLAS_API_ERROR__${JSON.stringify({ message: 'Not found', code: 'comment_not_found' })}`,
      }
    if (op.kind === 'setDeliverableCommentStatus') found.status = op.status
    else
      found.replies.push({
        id: crypto.randomUUID(),
        body: op.body,
        author: author('demo'),
        createdAt: new Date().toISOString(),
      })

    return { ok: true, value: { item: found } }
  }

  return null
}
