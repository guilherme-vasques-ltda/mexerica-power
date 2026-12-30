// Comments on a document (MEP-427): who and when stay in the database, the text and the quote go
// to a file next to the revisions, in the same place.
import { randomUUID } from 'node:crypto'

import { actorFor, permissions } from './access'
import { conflict, documents, readText, saveObject } from './storage'

import type { Actor } from './access'
import type { DriveComment } from './contract'
import type { Invitation } from './reviews'
import type { DocumentRow } from './storage'
import type { BotStorageContext } from '../bot-storage/files'

/**
 * A comment as the database keeps it: who and when. Its text and quote live in a file next to the
 * revisions (MEP-427); `text` and `quote` here only on a comment written before that.
 */
export type StoredComment = Omit<DriveComment, 'text' | 'quote' | 'unavailable'> & {
  external?: 'pending' | 'accepted' | 'declined'
  adjustment?: { ownerId: string; prepared: boolean }
  invitedAt?: string
  openedAt?: string
  fileId?: string
  text?: string
  quote?: string
}

const COMMENT_READS = 8
/** Only the newest comments are read at once; older ones come without their text. */
const COMMENT_TEXTS = 100

/** Adds a comment: its text goes to a file where the revisions are, its record to the document. */
export async function writeComment(
  ctx: BotStorageContext,
  actor: Actor,
  payerUserId: string,
  row: DocumentRow,
  { version, text, quote }: { version: number; text: string; quote?: string },
  invitation?: Invitation,
) {
  const meta = {
    id: randomUUID(),
    author: invitation ? 'external' : actor.userId,
    ...(invitation
      ? {
          external: 'pending' as const,
          invitedAt: invitation.invitedAt,
          openedAt: invitation.openedAt,
        }
      : {}),
    version,
    createdAt: new Date().toISOString(),
  }
  const bytes = new TextEncoder().encode(JSON.stringify({ text, ...(quote ? { quote } : {}) }))

  await saveObject(
    ctx,
    actor,
    payerUserId,
    row,
    { bytes, contentType: 'application/json', comment: true },
    async (file, session) => {
      if (
        invitation &&
        !(await permissions(await actorFor(actor.teamId, actor.userId))(row))?.canManage
      )
        conflict()
      row.comments.push({ ...meta, fileId: file._id })
      const updated = await documents().replaceOne(
        {
          _id: row._id,
          teamId: actor.teamId,
          sequence: row.sequence - 1,
          ...(invitation
            ? { 'review.token': invitation.token, 'review.expiresAt': { $gt: new Date() } }
            : {}),
        },
        row,
        { session },
      )

      if (!updated.matchedCount) conflict()
    },
  )
}

/** The comments with their text; one out of reach reads as unavailable, never as empty. */
export async function readComments(
  ctx: BotStorageContext,
  teamId: string,
  comments: StoredComment[],
): Promise<DriveComment[]> {
  const out: DriveComment[] = []

  const newest = comments.slice(-COMMENT_TEXTS)

  for (const { fileId, text, quote, adjustment: _adjustment, ...meta } of comments.slice(
    0,
    -COMMENT_TEXTS,
  ))
    out.push(
      fileId
        ? { ...meta, text: '', unavailable: true }
        : { ...meta, text: text ?? '', ...(quote ? { quote } : {}) },
    )
  for (let at = 0; at < newest.length; at += COMMENT_READS)
    out.push(
      ...(await Promise.all(
        newest
          .slice(at, at + COMMENT_READS)
          .map(async ({ fileId, text, quote, adjustment: _adjustment, ...meta }) => {
            if (!fileId) return { ...meta, text: text ?? '', ...(quote ? { quote } : {}) }
            try {
              const body = JSON.parse(await readText(ctx, teamId, fileId)) as {
                text?: unknown
                quote?: unknown
              }

              return {
                ...meta,
                text: typeof body.text === 'string' ? body.text : '',
                ...(typeof body.quote === 'string' ? { quote: body.quote } : {}),
              }
            } catch {
              return { ...meta, text: '', unavailable: true }
            }
          }),
      )),
    )

  return out
}
