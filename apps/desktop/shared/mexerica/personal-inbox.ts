/**
 * The person's own Slack and Asana in the Inbox, as the server lists it under
 * `/teams/:teamId/personal-inbox`. Tokens stay on the server.
 */
import { officialMcpMissing } from './official-mcp.ts'

export { newInitiator } from './official-mcp.ts'

export const INBOX_SOURCES = ['slack', 'asana'] as const

export type InboxSource = (typeof INBOX_SOURCES)[number]

export const INBOX_SOURCE_NAMES: Record<InboxSource, string> = { slack: 'Slack', asana: 'Asana' }

export const INBOX_COVERAGES = ['complete', 'partial', 'unavailable'] as const
export const INBOX_REASONS = [
  'rate_limited',
  'unreachable',
  'limit',
  'access',
  'changed',
  'gap',
] as const
export const INBOX_ITEM_REASONS = ['assigned', 'comment', 'mention', 'following'] as const
export const INBOX_MARKS = ['read', 'unread', 'dismiss', 'snooze', 'restore'] as const

export type InboxCoverage = (typeof INBOX_COVERAGES)[number]
export type InboxItemReason = (typeof INBOX_ITEM_REASONS)[number]

export type InboxSourceState = {
  source: InboxSource
  available: boolean
  canReply: boolean
  /** Present when a thread can be followed from a pasted link. */
  followsLinks?: true
}

export type InboxAccount = {
  id: string
  source: InboxSource
  name: string
  person: string
  workspace: string
  status: 'active' | 'reconnect'
  coverage: InboxCoverage
  reason?: (typeof INBOX_REASONS)[number]
  checkedAt: string
  retryAt?: string
  /** An interval in which the source did not reach the server. */
  gap?: { from: string; to: string; recovering: boolean; truncated: boolean }
}

export type InboxItem = {
  key: string
  accountId: string
  source: InboxSource
  reasons: InboxItemReason[]
  title: string
  place: string
  person?: string
  at: string
  version: number
  due?: { date: string } | { at: string }
  url: string
  read: boolean
  snoozedUntil?: string
  /** Present only when the server can follow this item's thread. */
  following?: boolean
}

export type PersonalInbox = {
  sources: InboxSourceState[]
  accounts: InboxAccount[]
  items: InboxItem[]
}

export type InboxMark = {
  accountId: string
  key: string
  version: number
  action: (typeof INBOX_MARKS)[number]
  until?: string
}

export type InboxContext = {
  entries: { id: string; person?: string; text: string; at: string }[]
  partial: boolean
}

export type InboxReturn = { teamId?: string; source?: InboxSource; error?: string }

const httpsHost = (value: unknown): string | null => {
  const url = typeof value === 'string' ? URL.parse(value) : null
  const plain = url?.protocol === 'https:' && !url.port && !url.username && !url.password

  return plain ? url.hostname : null
}

/** The only sign-in pages the app opens. */
export const isInboxSignInUrl = (value: unknown): value is string =>
  ['slack.com', 'app.asana.com'].includes(httpsHost(value) ?? '')

/** Where an item may open: Asana, or Slack and its workspaces. */
export function isInboxItemUrl(value: unknown): value is string {
  const host = httpsHost(value)

  return host === 'app.asana.com' || host === 'slack.com' || host?.endsWith('.slack.com') === true
}

export const inboxMissing = officialMcpMissing
