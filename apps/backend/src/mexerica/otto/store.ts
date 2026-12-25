import { createHash } from 'node:crypto'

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
  /** Each Bot the person makes later in the app is added to `botIds` when it is made. */
  newBots?: true
  createdAt: Date
  updatedAt: Date
}

export const ottoConnections = (): Collection<OttoConnection> =>
  db().collection<OttoConnection>('mexerica_otto_connections')

let indexes: Promise<unknown> | null = null

export function ready(): Promise<unknown> {
  indexes ??= Promise.all([
    ottoConnections().createIndex({ teamId: 1, userId: 1, accountId: 1 }, { unique: true }),
    ottoConnections().createIndex({ userId: 1 }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
