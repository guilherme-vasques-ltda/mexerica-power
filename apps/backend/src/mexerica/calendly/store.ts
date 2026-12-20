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
  /** Calendly's organization of the account's user, which a booking notice subscription names. */
  organization?: string | null
  /** Calendly's booking notices for this account, when this server can receive them. */
  hook?: CalendlyHook
  /** When making or checking the subscription last failed; cleared when it works again. */
  hookFailedAt?: Date
  /** Which notices the person wants; a missing one is on. */
  notices?: Partial<CalendlyNoticeSwitches>
  createdAt: Date
  updatedAt: Date
}

export type CalendlyNoticeKind = 'booked' | 'canceled' | 'rescheduled'
export type CalendlyNoticeSwitches = Record<CalendlyNoticeKind, boolean>

/** One booking notice subscription at Calendly, reached at an opaque path of its own. */
export type CalendlyHook = {
  /** sha256 of the path segment Calendly posts to; the segment itself is not stored. */
  idHash: string
  subscriptionUri: string
  /** The key Calendly signs each notice with, sealed for this record. */
  signingKey: CalendarSecret
  /** When the subscription was last seen active at Calendly. */
  checkedAt: Date
}

/** A notice already taken, kept a few days so Calendly's retries are not shown twice. */
export type CalendlyDelivery = {
  _id: string
  accountId: string
  /** For a rescheduled booking's canceled half: when the meeting was before moving. */
  previousStart?: string
  expiresAt: Date
}

/** What the Desktop shows as a system notification, kept two days at most. */
export type CalendlyNotice = {
  _id: ObjectId
  teamId: string
  userId: string
  accountId: string
  kind: CalendlyNoticeKind
  /** The guest's first name only. */
  guest: string
  eventName: string
  start: string
  previousStart: string | null
  /** sha256 of Calendly's invitee, so the other half of a reschedule finds this notice. */
  inviteeHash: string
  timezone: string | null
  seen: boolean
  createdAt: Date
  expiresAt: Date
}

export const calendlyConnections = (): Collection<CalendlyConnection> =>
  db().collection<CalendlyConnection>('mexerica_calendly_connections')

export const calendlyDeliveries = (): Collection<CalendlyDelivery> =>
  db().collection<CalendlyDelivery>('mexerica_calendly_deliveries')

export const calendlyNotices = (): Collection<CalendlyNotice> =>
  db().collection<CalendlyNotice>('mexerica_calendly_notices')

let indexes: Promise<unknown> | null = null

export function ready(): Promise<unknown> {
  indexes ??= Promise.all([
    calendlyConnections().createIndex({ teamId: 1, userId: 1, calendlyUser: 1 }, { unique: true }),
    calendlyConnections().createIndex({ userId: 1 }),
    calendlyConnections().createIndex({ 'hook.idHash': 1 }, { sparse: true }),
    calendlyDeliveries().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    calendlyNotices().createIndex({ userId: 1, seen: 1 }),
    calendlyNotices().createIndex({ accountId: 1, inviteeHash: 1 }),
    calendlyDeliveries().createIndex({ accountId: 1 }),
    calendlyNotices().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export const tokenContext = (connection: Pick<CalendlyConnection, '_id'>) =>
  `calendly-connection:${connection._id.toHexString()}:token`

export const signingContext = (connection: Pick<CalendlyConnection, '_id'>) =>
  `calendly-connection:${connection._id.toHexString()}:signing`

/** The key a Bot's permission on this account is checked under in the logs. */
export const calendlyConnectionKey = (connection: Pick<CalendlyConnection, '_id'>) =>
  `calendly:${connection._id.toHexString()}`
