import { createHash, randomBytes } from 'node:crypto'

import { db } from '@/lib/db'

import type { EncryptedSecret } from '@/lib/byos/secrets/shared'
import type { Collection, ObjectId } from 'mongodb'

export type OttoNetwork = {
  network: 'x' | 'linkedin' | 'threads'
  status: 'active' | 'expired' | 'missing'
  name: string | null
  handle: string | null
}

export type OttoPage = { id: string; name: string }

/** A person's own Otto account in one team, reached with their key. Never shared. */
export type OttoConnection = {
  _id: ObjectId
  teamId: string
  userId: string
  /** The person's entry in the team it was made in; it ends with that entry. */
  membership: number
  name: string
  key: EncryptedSecret
  /** sha256 of the key, to refuse the same key twice; never any part of the key itself. */
  keyHash: string
  /** Otto's own account id, from whoami. */
  accountId: string
  accountName: string | null
  accountEmail: string | null
  scopes: string[]
  networks: OttoNetwork[]
  pages: OttoPage[]
  /** `reconnect`: Otto refused the key; the person pastes a new one. */
  status: 'active' | 'reconnect'
  botIds: string[]
  createdAt: Date
  updatedAt: Date
}

/**
 * A publication or schedule shown to the person and waiting for their ok. It is honoured only
 * on a later message of theirs, for the same Bot, post, time and text.
 */
export type OttoConfirmation = {
  /** sha256 of the token handed to the Bot. */
  _id: string
  teamId: string
  userId: string
  botId: string
  connectionId: string
  action: 'publish' | 'schedule'
  postId: string
  at: string | null
  textHash: string
  turnKey: string
  expiresAt: Date
}

export const ottoConnections = (): Collection<OttoConnection> =>
  db().collection<OttoConnection>('mexerica_otto_connections')

export const ottoConfirmations = (): Collection<OttoConfirmation> =>
  db().collection<OttoConfirmation>('mexerica_otto_confirmations')

let indexes: Promise<unknown> | null = null

export function ready(): Promise<unknown> {
  indexes ??= Promise.all([
    ottoConnections().createIndex({ teamId: 1, userId: 1, accountId: 1 }, { unique: true }),
    ottoConnections().createIndex({ userId: 1 }),
    ottoConfirmations().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ottoConfirmations().createIndex({ teamId: 1, userId: 1 }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

export const randomToken = () => randomBytes(24).toString('base64url')
