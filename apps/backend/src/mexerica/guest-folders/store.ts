import { randomBytes } from 'node:crypto'

import { db } from '@/lib/db'
import { sha256Hex } from '@/mexerica/sha256-hex'

import type {
  GuestActivity,
  GuestLimits,
  GuestRights,
  GuestUsage,
  PublishedGuestFile,
} from './contract'
import type { ClientSession, Collection, Filter, UpdateFilter } from 'mongodb'

export const SHARE_COLLECTION = 'mexerica_guest_folder_shares'
export const VERSION_COLLECTION = 'mexerica_guest_folder_versions'
export const EVENT_COLLECTION = 'mexerica_guest_folder_events'

export type FolderScope = { teamId: string; ownerId: string; sessionId: string }

export type Share = FolderScope & {
  _id: string
  name: string
  title: string
  rights: GuestRights
  limits: GuestLimits
  used: GuestUsage
  inviteHash?: string
  sessionHash?: string
  enteredAt?: Date
  expiresAt: Date
  revokedAt?: Date
  purgeAt: Date
  auditWrites?: number
}

export type Version = FolderScope & {
  _id: string
  publishedAt: Date
  revision?: string
  files: PublishedGuestFile[]
  purgeAt: Date
}

export type FolderEvent = FolderScope &
  Pick<GuestActivity, 'shareId' | 'guestName' | 'by' | 'action' | 'path' | 'count'> & {
    _id: string
    text?: string
    firstAt: Date
    lastAt: Date
    purgeAt: Date
  }

export const shares = () => db().collection<Share>(SHARE_COLLECTION)
export const versions = () => db().collection<Version>(VERSION_COLLECTION)
export const events = () => db().collection<FolderEvent>(EVENT_COLLECTION)

export const scopeOf = ({ teamId, ownerId, sessionId }: FolderScope) => ({
  teamId,
  ownerId,
  sessionId,
})
export const activeAt = (now: Date) => ({
  revokedAt: { $exists: false as const },
  expiresAt: { $gt: now },
})

export const DAY_MS = 86_400_000
export const retentionEnd = (now: Date) => new Date(now.getTime() + 180 * DAY_MS)
export const credential = () => randomBytes(32).toString('base64url')
export const credentialHash = (value: string) => sha256Hex(value)
export const shareIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u
export const credentialPattern = /^[A-Za-z0-9_-]{43}$/u

const expires = (collection: Collection<Share> | Collection<Version> | Collection<FolderEvent>) =>
  collection.createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 })
let indexes: Promise<unknown> | undefined

export function ensureIndexes() {
  indexes ??= Promise.all([
    expires(shares()),
    expires(versions()),
    expires(events()),
    shares().createIndex({ teamId: 1, ownerId: 1, sessionId: 1, expiresAt: -1 }),
    versions().createIndex({ teamId: 1, ownerId: 1, sessionId: 1 }),
    events().createIndex({ teamId: 1, ownerId: 1, sessionId: 1, lastAt: -1 }),
    events().createIndex({ shareId: 1, lastAt: -1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export const revocation = (now: Date): UpdateFilter<Share> => ({
  $set: { revokedAt: now, purgeAt: retentionEnd(now) },
  $unset: { inviteHash: '', sessionHash: '' },
})

export async function eraseGuestFolders(
  filter: Pick<Filter<Share>, keyof FolderScope>,
  session: ClientSession,
) {
  // All guest event writers lock their invitation. Erase it before the events it protects.
  await shares().deleteMany(filter, { session })
  await versions().deleteMany(filter, { session })
  await events().deleteMany(filter, { session })
}

export async function revokeGuestFolderMembership(
  teamId: string,
  ownerId: string,
  session: ClientSession,
) {
  await shares().updateMany(
    { teamId, ownerId, revokedAt: { $exists: false } },
    revocation(new Date()),
    { session },
  )
  await versions().deleteMany({ teamId, ownerId }, { session })
}
