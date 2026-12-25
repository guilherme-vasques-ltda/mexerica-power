import { db } from '@/lib/db'

import type { SyncLink } from './sync/types'
import type { TodoistClient, TodoistTokens } from './oauth'
import type { ConfirmedBots } from '../connection-bot-access'
import type { ConnectionEffect } from '../connection-policy'
import type { CalendarSecret } from '../google-calendar/seal'
import type { Collection, ObjectId } from 'mongodb'

/** Two authorizations that never stand in for each other: the Bots' and the task sync's. */
export const TODOIST_PURPOSES = ['bots', 'sync'] as const
export type TodoistPurpose = (typeof TODOIST_PURPOSES)[number]

/** This server as Todoist knows it, registered once per use and callback address. */
export type TodoistClientRow = { _id: string; client: CalendarSecret; createdAt: Date }

export type TodoistAccount = { subject: string; email: string; name: string }

/** Everything one authorization needs, sealed together and never sent to the app or to a Bot. */
export type TodoistGrant = TodoistTokens & { client: TodoistClient }

export type TodoistPending = {
  /** sha256 of the state sent to Todoist. */
  _id: string
  teamId: string
  userId: string
  purpose: TodoistPurpose
  phase: 'authorizing' | 'exchanging' | 'approved'
  /** sha256 of the secret the starting app holds; completion needs it. */
  initiatorHash: string
  /** Who will use a new account, confirmed by the person before the sign-in. */
  botAccess?: ConfirmedBots
  membership: number
  /** The PKCE verifier and the client the sign-in started with. */
  secret: CalendarSecret
  grant?: CalendarSecret
  codeHash?: string
  createdAt: Date
  expiresAt: Date
}

export type TodoistBotGrant = { botId: string; effects: ConnectionEffect[] }

/** A person's own Todoist account in one team, for one purpose. Never shared. */
export type TodoistConnection = TodoistAccount & {
  _id: ObjectId
  teamId: string
  userId: string
  /** The person's entry in the team it was made in; it ends with that entry. */
  membership: number
  purpose: TodoistPurpose
  /** `reconnect`: Todoist ended the authorization, and what was kept of it was discarded. */
  status: 'active' | 'reconnect'
  /** Bumped on every write of the grant; a refresh that started on an older one is discarded. */
  generation: number
  scopes: string[]
  grant?: CalendarSecret
  lease?: { id: string; until: Date }
  /** Purpose `bots` only: what each Bot may do, and the projects any Bot may reach. */
  bots: TodoistBotGrant[]
  /** Each Bot the person makes later in the app is added to `bots` when it is made. */
  newBots?: true
  allProjects: boolean
  projectIds: string[]
  createdAt: Date
  updatedAt: Date
}

export const todoistClients = (): Collection<TodoistClientRow> =>
  db().collection<TodoistClientRow>('mexerica_todoist_clients')

export const todoistPending = (): Collection<TodoistPending> =>
  db().collection<TodoistPending>('mexerica_todoist_pending')

export const todoistConnections = (): Collection<TodoistConnection> =>
  db().collection<TodoistConnection>('mexerica_todoist_connections')

export const todoistSyncs = (): Collection<SyncLink> =>
  db().collection<SyncLink>('mexerica_todoist_syncs')

let indexes: Promise<unknown> | null = null

export function ready(): Promise<unknown> {
  indexes ??= Promise.all([
    todoistPending().createIndex({ userId: 1 }),
    todoistPending().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    todoistConnections().createIndex({ teamId: 1, userId: 1, purpose: 1 }, { unique: true }),
    todoistConnections().createIndex({ userId: 1 }),
    todoistSyncs().createIndex({ teamId: 1, userId: 1 }, { unique: true }),
    todoistSyncs().createIndex({ userId: 1 }),
    todoistSyncs().createIndex({ state: 1, nextAt: 1 }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export const clientContext = (id: string) => `todoist-client:${id}`

export const pendingContext = (stateHash: string, field: 'secret' | 'grant') =>
  `todoist-pending:${stateHash}:${field}`

export const connectionContext = (row: Pick<TodoistConnection, '_id'>) =>
  `todoist-connection:${row._id.toHexString()}:grant`
