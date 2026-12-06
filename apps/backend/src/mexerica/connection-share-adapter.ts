import type { ClientSession } from 'mongodb'

/** A connection as the requests see it, whatever kind it is. */
export type Shareable = {
  id: string
  ownerId: string
  /** The service's own name, the one automatic names are made of. */
  serviceLabel: string
  identity: string | null
  personalScope: string
  teamScope: string
  view: Record<string, unknown>
}

/**
 * What a kind of connection (`composio` here; `mcp` with MEP-78) supplies: its private and
 * shared rows, the locks a move runs under and the move itself. Requests, names and numbers
 * are the same for every kind.
 */
export type ShareAdapter = {
  kind: string
  /** The owner's own connection while it is still private, or null. */
  privateOne(teamId: string, id: string, session?: ClientSession): Promise<Shareable | null>
  /** A connection that was shared from someone's private space, or null. */
  sharedOne(teamId: string, id: string, session?: ClientSession): Promise<Shareable | null>
  /** Brings the team space's names up to date, as the team's lists would. */
  teamNames(teamId: string, userId: string, shareable: Shareable): Promise<void>
  /** Runs body in one transaction holding the owner's and then the team's lock. */
  locked(
    teamId: string,
    ownerId: string,
    body: (session: ClientSession) => Promise<void>,
  ): Promise<void>
  /**
   * Moves it into the team, listed for its owner, and closes what other members' bots were
   * given; refuses when the team is full.
   */
  share(teamId: string, shareable: Shareable, actor: string, session: ClientSession): Promise<void>
  /** Takes it back to its owner's space and closes what other members' bots were given. */
  unshare(
    teamId: string,
    shareable: Shareable,
    actor: string,
    session: ClientSession,
  ): Promise<void>
}
