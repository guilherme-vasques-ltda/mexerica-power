import { db } from '@/lib/db'

/** An app that registered itself. Its name is only what it says about itself. */
export type ExternalClient = {
  _id: string
  name: string | null
  redirectUris: string[]
  expiresAt: Date
}

/** An authorization the app asked for and the person has not answered yet. */
export type ExternalRequest = {
  _id: string
  clientId: string
  redirectUri: string
  state: string
  codeChallenge: string
  expiresAt: Date
}

/** What a person let one app see, in one team. Its row is the authority: no row, no access. */
export type ExternalConnection = {
  _id: string
  userId: string
  teamId: string
  clientId: string
  clientName: string | null
  redirectUri: string
  botIds: string[]
  /** When the person allowed it: what "sign out everywhere" and leaving the team compare with. */
  grantedAt: Date
  expiresAt: Date
  lastUsedAt?: Date
}

export type KeyOwner = { connectionId: string; userId: string; teamId: string; clientId: string }

export type ExternalKey = KeyOwner & {
  /** The hash of the key; the key itself is never stored. */
  _id: string
  kind: 'code' | 'access' | 'refresh'
  expiresAt: Date
  usedAt?: Date
  /** Only on a code: what the connection will be once the app proves it asked. */
  grant?: { connection: ExternalConnection; codeChallenge: string }
}

export const externalClients = () =>
  db().collection<ExternalClient>('mexerica_external_mcp_clients')
export const externalRequests = () =>
  db().collection<ExternalRequest>('mexerica_external_mcp_requests')
export const externalConnections = () =>
  db().collection<ExternalConnection>('mexerica_external_mcp_connections')
export const externalKeys = () => db().collection<ExternalKey>('mexerica_external_mcp_keys')
