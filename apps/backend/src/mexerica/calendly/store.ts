import { db } from '@/lib/db'

import type { ConnectionEffect } from '../connection-policy'
import type { CalendarSecret } from '../google-calendar/seal'
import type { Collection, ObjectId } from 'mongodb'

/** What one Bot of the person may do on one Calendly account. */
export type CalendlyBotGrant = { botId: string; effects: ConnectionEffect[] }

/** A person's own Calendly account in one team, by the key they pasted. Never shared. */
export type CalendlyConnection = {
  _id: ObjectId
  teamId: string
  userId: string
  /** The person's entry in the team it was made in; it ends with that entry. */
  membership: number
  /** Calendly's URI of the account's user, the stable id of the account. */
  calendlyUser: string
  calendlyName: string
  email: string
  timezone: string | null
  schedulingUrl: string | null
  /** The name shown in the app ("Calendly", "Calendly 2"), editable. */
  name: string
  /** The pasted key, sealed for this record; it never leaves the server. */
  token: CalendarSecret
  /** The last 4 characters of the key, so the person can tell keys apart. */
  tokenTail: string
  /** `reconnect`: Calendly refused the key; the person pastes a new one. */
  status: 'active' | 'reconnect'
  /** Permissions of the key that Calendly said are missing. */
  missingScopes: string[]
  /** Whether the key belongs to an administrator of a Calendly organization; null if unknown. */
  orgAdmin: boolean | null
  bots: CalendlyBotGrant[]
  createdAt: Date
  updatedAt: Date
}

export const calendlyConnections = (): Collection<CalendlyConnection> =>
  db().collection<CalendlyConnection>('mexerica_calendly_connections')

let indexes: Promise<unknown> | null = null

export function ready(): Promise<unknown> {
  indexes ??= Promise.all([
    calendlyConnections().createIndex({ teamId: 1, userId: 1, calendlyUser: 1 }, { unique: true }),
    calendlyConnections().createIndex({ userId: 1 }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export const tokenContext = (connection: Pick<CalendlyConnection, '_id'>) =>
  `calendly-connection:${connection._id.toHexString()}:token`

/** The key a Bot's permission on this account is checked under in the logs. */
export const calendlyConnectionKey = (connection: Pick<CalendlyConnection, '_id'>) =>
  `calendly:${connection._id.toHexString()}`
