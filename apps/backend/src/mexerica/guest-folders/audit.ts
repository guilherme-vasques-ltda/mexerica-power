import { randomUUID } from 'node:crypto'

import { withTransaction } from '@/lib/db'

import { activeAt, credentialHash, events, retentionEnd, scopeOf, shares } from './store'

import type { GuestActivity, GuestMessage } from './contract'
import type { FolderEvent, FolderScope, Share } from './store'
import type { ClientSession } from 'mongodb'

type Action = Pick<FolderEvent, 'by' | 'action' | 'path' | 'text' | 'guestName' | 'shareId'>
const READ_WINDOW_MS = 10 * 60_000

export const guestActor = (share: Share) => ({
  by: 'guest' as const,
  shareId: share._id,
  guestName: share.name,
})

export const ownerActor = (share?: Share) => ({
  by: 'owner' as const,
  ...(share && { shareId: share._id, guestName: share.name }),
})

// Callers in an existing transaction have already locked the parent of the event.
export async function audit(scope: FolderScope, action: Action, session: ClientSession) {
  const now = new Date()
  const row = {
    ...scopeOf(scope),
    ...action,
    purgeAt: retentionEnd(now),
    firstAt: now,
    lastAt: now,
    count: 1,
  }

  if (action.action === 'list' || action.action === 'file') {
    const bucket = Math.floor(now.getTime() / READ_WINDOW_MS)
    const id = credentialHash(JSON.stringify([action.shareId, action.action, action.path, bucket]))
    const { firstAt, lastAt, purgeAt, count, ...identity } = row
    const change = {
      $setOnInsert: identity,
      $min: { firstAt },
      $max: { lastAt, purgeAt },
      $inc: { count },
    }

    await events().updateOne({ _id: id }, change, { upsert: true, session })

    return
  }

  await events().insertOne({ _id: randomUUID(), ...row }, { session })
}

export async function auditGuest(
  share: Share,
  action: 'list' | 'file' | 'denied' | 'quota',
  path?: string,
) {
  if (!share.sessionHash) return false
  let recorded = false

  await withTransaction(async (session) => {
    // Writing the invitation makes this conflict with revocation and erasure. A snapshot read
    // alone could keep seeing an invitation that was deleted before the event committed.
    const locked = await shares().findOneAndUpdate(
      {
        ...scopeOf(share),
        _id: share._id,
        sessionHash: share.sessionHash,
        ...activeAt(new Date()),
      },
      { $inc: { auditWrites: 1 } },
      { session },
    )

    recorded = locked !== null
    if (locked) await audit(locked, { ...guestActor(locked), action, path }, session)
  })

  return recorded
}

export const activityView = (row: FolderEvent): GuestActivity => ({
  id: row._id,
  shareId: row.shareId,
  guestName: row.guestName,
  by: row.by,
  action: row.action,
  path: row.path,
  firstAt: row.firstAt.toISOString(),
  lastAt: row.lastAt.toISOString(),
  count: row.count,
})

export function messageView(row: FolderEvent): GuestMessage | null {
  if (
    row.by !== 'guest' ||
    (row.action !== 'comment' && row.action !== 'request') ||
    !row.shareId ||
    !row.guestName ||
    !row.text
  )
    return null

  return {
    id: row._id,
    shareId: row.shareId,
    guestName: row.guestName,
    kind: row.action,
    text: row.text,
    sentAt: row.firstAt.toISOString(),
  }
}
