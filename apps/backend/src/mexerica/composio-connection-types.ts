import type { BotAccessChoice } from './connection-bot-access'
import type { ObjectId } from 'mongodb'

import type { TeamCatalogKind } from './composio-google-toolkits'
import type { ComposioProject } from './composio-project-tools'

export type ComposioConnection = {
  _id: ObjectId
  teamId: string
  userId?: string
  /** `team`: a team connection (MEP-96); it has no `userId`, its administrator is `authorizedBy`. */
  space: 'personal' | 'team'
  toolkit: string
  serviceName: string
  composioUserId: string
  composioAccountId: string
  authConfigId: string
  projectCandidate?: true
  /** Connected with the member's own key on the hosted page, through the generic key flow. */
  genericKey?: true
  projectBinding?: { revision: string; project: ComposioProject }
  membership?: number // Its team entry (see `membershipIn`); absent on earlier rows.
  /**
   * The older record this row was moved from, which stays: a member's personal record (for
   * triggers and the profile), or a team's Figma or Trello binding (MEP-99), still served by its
   * own route.
   */
  migratedFrom?: { kind: 'personal' | TeamCatalogKind; id: ObjectId }
  /** The name and number the older record had, taken once by the names API. */
  migratedName?: { name?: string; number?: number }
  /** A team connection's members whose bots may use it; empty or missing: no one. */
  memberAllowList?: string[]
  /** The team entry each listed member had when listed: once they leave, even if they come back, they are out. */
  listedAs?: Record<string, number>
  /** Counts the changes to a team connection's list; a list saved from an older one is refused. */
  listRevision?: number
  /** When the administrator who authorized a team connection left; it waits for a reconnection. */
  orphanedAt?: Date
  /** Who authorized a team connection, kept apart so no server reads the row as their own. */
  authorizedBy?: string
  /** When its owner's own connection became a team connection; taking it back clears it. */
  sharedAt?: Date
  identity: string | null
  /** `active_key`: a key connection, a value earlier builds do not treat as active. */
  status: 'active' | 'active_key' | 'needs_reconnect'
  createdAt: Date
  updatedAt: Date
}

export type PendingConnection = {
  _id: string
  teamId: string
  userId: string
  toolkit: string
  serviceName: string
  composioAccountId: string
  authConfigId: string
  projectCandidate?: true
  personalKey?: true
  personalKeyAlias?: string
  personalKeyCodeHash?: string
  /** A key attempt only a build that knows it can finish; earlier builds cannot adopt it. */
  genericKey?: true
  genericCodeHash?: string
  /** Which Bots the member confirmed for the new account, saved with it once it connects. */
  botAccess?: BotAccessChoice
  reconnectOf?: ObjectId
  reconnectRevision?: Date
  /** An administrator's attempt for the team; only the team completion adopts it. */
  space?: 'team'
  teamCodeHash?: string
  codeHash?: string
  expiresAt: Date
  /** Absent on attempts saved by an earlier build. */
  openedAt?: Date
  membership?: number // The team entry it was opened in; absent on earlier attempts.
  /** A completion is turning it into a connection right now. */
  processing?: boolean
  /** Its member was deleted while Composio opened the link. */
  cancelled?: boolean
  attempts?: number
  nextAttemptAt?: Date
  /** A sweep is revoking it at Composio; it can no longer become a connection. */
  revokingAt?: Date
}
