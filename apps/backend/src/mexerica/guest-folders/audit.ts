import { randomUUID } from 'node:crypto'

import { credentialHash, events, retentionEnd, scopeOf } from './store'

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

export async function audit(scope: FolderScope, action: Action, session?: ClientSession) {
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

    try {
      await events().updateOne({ _id: id }, change, { upsert: true })
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error
      const written = await events().updateOne({ _id: id }, change)

      if (!written.matchedCount) throw error
    }

    return
  }

  await events().insertOne({ _id: randomUUID(), ...row }, { session })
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
