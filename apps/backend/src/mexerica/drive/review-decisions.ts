import { missing } from './access'
import { sourceOf } from './approved-source'
import { readComments } from './comments'
import { fence, manager, revision, waitsFor } from './review-access'
import { conflict, documents, readContent } from './storage'

import type { StoredComment } from './comments'
import type { ReviewAccess as Access } from './review-access'
import type { DocumentRow } from './storage'

async function reviewDraft({ ctx, actor }: Access, row: DocumentRow, comment: StoredComment) {
  const rev = revision(row, comment.version)
  const text = (await readComments(ctx, row.teamId, [comment]))[0]?.text

  if (!rev || !text) return conflict()
  const content = await readContent(ctx, row.teamId, rev)
  const source = await sourceOf(actor, row, rev)

  return { title: rev.title, version: comment.version, content, text, source }
}

export async function decide(access: Access, row: DocumentRow, id: string, accept: boolean) {
  const { actor } = access
  const comment = row.comments.find((c) => c.id === id)

  if (!comment || (await waitsFor(row.teamId)(row, comment)) !== 'anyone') return conflict()
  const draft = accept ? await reviewDraft(access, row, comment) : undefined

  await manager(actor, row)
  const saved = await documents().updateOne(
    { ...fence(row), 'comments.id': id },
    {
      ...(accept
        ? {
            $set: {
              'comments.$.external': 'accepted',
              'comments.$.adjustment': { ownerId: actor.userId, prepared: false },
            },
          }
        : {
            $set: { 'comments.$.external': 'declined' },
            $unset: { 'comments.$.adjustment': '' },
          }),
      $inc: { sequence: 1 },
    },
  )

  if (!saved.matchedCount) return conflict()

  return draft ? { ...draft, recoverable: true } : { ok: true }
}

export async function adjustment(access: Access, row: DocumentRow, id: string, prepared: boolean) {
  const { actor } = access
  const ownerId = actor.userId
  const comment = row.comments.find(
    (c) => c.id === id && c.external === 'accepted' && c.adjustment?.ownerId === ownerId,
  )

  if (!comment) return missing()
  if (comment.adjustment?.prepared) return prepared ? { ok: true } : conflict()
  const draft = prepared ? undefined : await reviewDraft(access, row, comment)
  const match = {
    ...fence(row),
    comments: { $elemMatch: { id, external: 'accepted', 'adjustment.ownerId': ownerId } },
  }

  await manager(actor, row)
  if (draft) {
    if (!(await documents().findOne(match, { projection: { _id: 1 } }))) return conflict()

    return { ...draft, recoverable: true }
  }
  const saved = await documents().updateOne(match, {
    $set: { 'comments.$.adjustment.prepared': true },
    $inc: { sequence: 1 },
  })

  return saved.matchedCount ? { ok: true } : conflict()
}
