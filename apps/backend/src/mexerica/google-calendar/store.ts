import { randomBytes } from 'node:crypto'

import { db } from '@/lib/db'
import { sha256Hex } from '@/mexerica/sha256-hex'

import type { CalendarSecret } from './seal'
import type { Collection, ObjectId } from 'mongodb'

/**
 * A sign-in in flight. `authorizing` waits for Google; `exchanging` took the code once; `approved`
 * holds the sealed grant until the app that started it claims it with a one-time code of ours.
 */
export type GoogleCalendarPending = {
  /** sha256 of the state sent to Google. */
  _id: string
  teamId: string
  userId: string
  phase: 'authorizing' | 'exchanging' | 'approved'
  /** sha256 of the secret the starting app holds; completion needs it. */
  initiatorHash: string
  /** The person's entry in the team when the sign-in started. */
  membership: number
  verifier: CalendarSecret
  grant?: CalendarSecret
  codeHash?: string
  createdAt: Date
  expiresAt: Date
}

export type GoogleCalendarGrant = {
  accessToken: string
  refreshToken: string | null
  expiresAt: number | null
  scopes: string[]
  /** Google's stable account id (`sub`), never the e-mail. */
  subject: string
  email: string
}

type AgentConsent = {
  stateHash: string
  clientId: string
}

type AgentProof = {
  initiatorHash: string
  sessionHash: string
  expiresAt: Date
}

export type GoogleCalendarAgentGrant = AgentConsent &
  (
    | (AgentProof & {
        phase: 'authorizing' | 'exchanging'
        verifier: CalendarSecret
      })
    | { phase: 'cancelled'; expiresAt: Date }
    | (AgentProof & { phase: 'approved'; grant: CalendarSecret; codeHash: string })
    | { phase: 'active'; grant: CalendarSecret; lease?: { id: string; until: Date } }
    | {
        phase: 'closing'
        grant: CalendarSecret
        nextAt: Date
        attempts: number
        lease?: { id: string; until: Date }
      }
  )

/** A person's own Google account in one team. Never shared with the team. */
export type GoogleCalendarConnection = {
  _id: ObjectId
  teamId: string
  userId: string
  /** The person's entry in the team it was made in; it ends with that entry. */
  membership: number
  subject: string
  email: string
  label: string | null
  /** `reconnect`: the grant is unusable and was discarded; `closing`: being disconnected. */
  status: 'active' | 'reconnect' | 'closing'
  /** Bumped on every write of the grant; a refresh that started on an older one is discarded. */
  generation: number
  scopes: string[]
  grant?: CalendarSecret
  accessExpiresAt?: Date | null
  agent?: GoogleCalendarAgentGrant
  /** Calendars the person keeps away from their Bots. */
  hiddenCalendarIds: string[]
  lease?: { id: string; until: Date }
  /** While `closing`: Google did not confirm the revocation yet, so the sweep tries again. */
  revoke?: { attempts: number; nextAt: Date }
  createdAt: Date
  updatedAt: Date
}

export const googleCalendarPending = (): Collection<GoogleCalendarPending> =>
  db().collection<GoogleCalendarPending>('mexerica_google_calendar_pending')

export const googleCalendarConnections = (): Collection<GoogleCalendarConnection> =>
  db().collection<GoogleCalendarConnection>('mexerica_google_calendar_connections')

/** A pending sign-in is kept a day after it expires, so the sweep can still revoke its grant. */
export const PENDING_KEEP_SECONDS = 24 * 60 * 60

let indexes: Promise<unknown> | null = null

export function ready(): Promise<unknown> {
  indexes ??= Promise.all([
    googleCalendarPending().createIndex({ teamId: 1, userId: 1 }),
    googleCalendarPending().createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: PENDING_KEEP_SECONDS },
    ),
    googleCalendarConnections().createIndex({ teamId: 1, userId: 1, subject: 1 }, { unique: true }),
    googleCalendarConnections().createIndex({ userId: 1 }),
    googleCalendarConnections().createIndex({ 'agent.stateHash': 1 }, { sparse: true }),
    googleCalendarConnections().createIndex({ 'agent.expiresAt': 1 }, { sparse: true }),
    googleCalendarConnections().createIndex({ 'agent.nextAt': 1 }, { sparse: true }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export const sha256 = (value: string) => sha256Hex(value)

export const randomToken = () => randomBytes(32).toString('base64url')

export const pendingContext = (stateHash: string, field: 'verifier' | 'grant') =>
  `google-pending:${stateHash}:${field}`

export const connectionContext = (connection: Pick<GoogleCalendarConnection, '_id'>) =>
  `google-connection:${connection._id.toHexString()}:grant`

export const agentContext = (
  connection: Pick<GoogleCalendarConnection, '_id'>,
  stateHash: string,
  field: 'verifier' | 'grant',
) => `google-agent:${connection._id.toHexString()}:${stateHash}:${field}`
