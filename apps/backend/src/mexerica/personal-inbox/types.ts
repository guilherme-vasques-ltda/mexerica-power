// The contract of the personal Inbox: what the app reads and what each source has to provide.
export const INBOX_SOURCES = ['slack', 'asana'] as const

export type InboxSource = (typeof INBOX_SOURCES)[number]
export type InboxCoverage = 'complete' | 'partial' | 'unavailable'
/** Why a read is not complete. `changed`: the account changed while it was being read. */
export type InboxReason = 'rate_limited' | 'unreachable' | 'limit' | 'access' | 'changed' | 'gap'
export type InboxDue = { date: string } | { at: string }

export type InboxFetch = (url: string, init: RequestInit) => Promise<Response>
export type InboxDeps = {
  fetch?: InboxFetch
  now?: () => number
  /** Nobody is waiting on a screen for this call. */
  background?: true
}

export type InboxGrant = {
  accessToken: string
  refreshToken: string | null
  expiresAt: number | null
  scopes: string[]
}

export type InboxIdentity = {
  externalUserId: string
  /** Empty when one authorization covers every workspace of the person. */
  workspaceId: string
  /** What tells this account apart from the person's others. */
  name: string
  person: string
  workspace: string
}

export type InboxAccess = {
  accountId: string
  externalUserId: string
  workspaceId: string
  scopes: string[]
  accessToken: string
  /** Changes when the authorization does: what was kept in memory under another one is void. */
  generation: number
}

export type InboxSourceItem = {
  /** Stable for one task or thread within the account: ids only, never content. */
  ref: string
  reasons: string[]
  title: string
  place: string
  person?: string
  at: string
  /** Grows with new activity. */
  version: number
  due?: InboxDue
  url: string
  /** Present where the person can follow the thread of this item. */
  following?: boolean
}

export type InboxListing = {
  items: InboxSourceItem[]
  coverage: InboxCoverage
  reason?: InboxReason
  retryAt?: string
  gap?: InboxGap
}

/** An interval in which the source did not reach this server. */
export type InboxGap = { from: string; to: string; recovering: boolean; truncated: boolean }

export type InboxContext = {
  entries: { id: string; person?: string; text: string; at: string }[]
  partial: boolean
  /** Where a reply would go, for a source that takes replies. */
  target?: InboxReplyTarget
}

export type InboxReplyTarget = { place: string; person?: string; shared: boolean }

/** Why a reply was not sent. */
export type InboxReplyRefusal =
  'access' | 'rate_limited' | 'unreachable' | 'changed' | 'shared' | 'rejected' | 'not_found'

/** `unknown`: it may or may not be there, and only looking tells. */
export type InboxSendOutcome =
  | { state: 'sent'; message?: string }
  | { state: 'unknown' }
  | { state: 'failed'; reason: InboxReplyRefusal }

/** What a source that takes replies in the person's name provides. */
export type InboxReplies = {
  /** Whether this authorization may write. */
  allowed(scopes: string[]): boolean
  /**
   * Confirms the destination, asks `stillCurrent` right before posting, and posts once. Throws only
   * when nothing was posted.
   */
  send(
    account: InboxAccess,
    reply: {
      ref: string
      text: string
      operationId: string
      /** The person saw that the destination is shared with another company. */
      seenShared: boolean
      stillCurrent: () => Promise<boolean>
    },
    deps: InboxDeps,
  ): Promise<InboxSendOutcome>
  /** Looks for the person's own message since a send started. `complete`: all of it was read. */
  find(
    account: InboxAccess,
    look: {
      ref: string
      since: number
      from?: string
      matches: (text: string, mark?: string, message?: string) => boolean
      /** Whether a message is already known to be another reply. */
      taken: (message: string) => boolean
    },
    deps: InboxDeps,
  ): Promise<{ found: boolean; message?: string; complete: boolean; from?: string }>
}

/** Whether the person already put this version of an item away. */
export type InboxDismissed = (ref: string, version: number) => boolean

/** Why a pasted link was refused, or the item it now follows. */
export type InboxLinkResult =
  | { refused: 'invalid' | 'workspace' | 'private' | 'missing' }
  | { ref: string; version: number; created: boolean }

/** `auth`: the source no longer takes the token. `access`: the person cannot see this any more. */
export class InboxError extends Error {
  constructor(
    readonly kind: 'auth' | 'access' | 'rate_limited' | 'failed',
    readonly retryAt?: number,
  ) {
    super(`Inbox source failed (${kind})`)
    this.name = 'InboxError'
  }
}

/** One source. It fails with `InboxError`, and no message of its own carries outside content. */
export type InboxProvider = {
  source: InboxSource
  available(): boolean
  canReply(): boolean
  authorizeUrl(args: {
    redirectUri: string
    state: string
    codeChallenge: string
    /** Also ask to write; only when the person allows replies. */
    write?: boolean
  }): string
  replies?: InboxReplies
  exchange(
    args: { code: string; redirectUri: string; verifier: string; write?: boolean },
    deps: InboxDeps,
  ): Promise<{ grant: InboxGrant; identity: InboxIdentity }>
  refresh?(grant: InboxGrant, deps: InboxDeps): Promise<InboxGrant>
  /** Whether the source confirmed that the authorization ended. */
  revoke(grant: InboxGrant, deps: InboxDeps): Promise<boolean>
  /** `dismissed` lets a source with a cap leave those out before cutting. */
  list(account: InboxAccess, deps: InboxDeps, dismissed?: InboxDismissed): Promise<InboxListing>
  context(account: InboxAccess, ref: string, deps: InboxDeps): Promise<InboxContext>
  /** Follows the thread of one item, or stops. */
  follow?(accountId: string, ref: string, following: boolean, deps: InboxDeps): Promise<void>
  /** Follows the thread of a message from its link at the source. */
  followLink?(account: InboxAccess, link: string, deps: InboxDeps): Promise<InboxLinkResult>
  /** The person saw the notice of an interval that ends at `until` or before. */
  acknowledgeGap?(accountId: string, until: Date): Promise<void>
  /** Drops what the source keeps about an account that is being removed. */
  forget?(accountId: string): Promise<void>
}
