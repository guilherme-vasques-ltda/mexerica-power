// Reads what the server sent. What the app does not understand is left out, and an account that
// lost a row this way is never reported as read in full.
import { oneOf, record, text } from './json-shape.ts'
import {
  INBOX_COVERAGES,
  INBOX_ITEM_REASONS,
  INBOX_REASONS,
  INBOX_REPLY_STATES,
  INBOX_SOURCES,
  isInboxItemUrl,
} from './personal-inbox.ts'

import type {
  InboxAccount,
  InboxContext,
  InboxItem,
  InboxReplyOutcome,
  InboxSourceState,
  PersonalInbox,
} from './personal-inbox.ts'

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const string = (value: unknown): value is string => typeof value === 'string'
const time = (value: unknown): value is string => string(value) && !Number.isNaN(Date.parse(value))

function parseSource(value: unknown): InboxSourceState | null {
  const row = record(value)

  if (!row || !oneOf(row.source, INBOX_SOURCES)) return null

  return {
    source: row.source,
    available: row.available === true,
    canReply: row.canReply === true,
    ...(row.followsLinks === true && { followsLinks: true }),
  }
}

function parseGap(value: unknown): Pick<InboxAccount, 'gap'> {
  const gap = record(value)

  if (!gap || !time(gap.from) || !time(gap.to)) return {}
  const { from, to } = gap

  return {
    gap: { from, to, recovering: gap.recovering === true, truncated: gap.truncated === true },
  }
}

function parseAccount(value: unknown): InboxAccount | null {
  const row = record(value)

  if (!row || !text(row.id) || !oneOf(row.source, INBOX_SOURCES)) return null

  return {
    id: row.id,
    source: row.source,
    name: string(row.name) ? row.name : '',
    person: string(row.person) ? row.person : '',
    workspace: string(row.workspace) ? row.workspace : '',
    status: row.status === 'active' ? 'active' : 'reconnect',
    coverage: oneOf(row.coverage, INBOX_COVERAGES) ? row.coverage : 'unavailable',
    ...(oneOf(row.reason, INBOX_REASONS) && { reason: row.reason }),
    checkedAt: time(row.checkedAt) ? row.checkedAt : new Date(0).toISOString(),
    ...(time(row.retryAt) && { retryAt: row.retryAt }),
    ...parseGap(row.gap),
  }
}

function parseDue(value: unknown): InboxItem['due'] {
  const due = record(value)

  if (string(due?.date) && /^\d{4}-\d{2}-\d{2}$/.test(due.date)) return { date: due.date }

  return time(due?.at) ? { at: due.at } : undefined
}

function parseOpenReply(value: unknown): Pick<InboxItem, 'reply'> {
  const reply = record(value)

  if (!reply || !text(reply.operationId)) return {}
  const state = oneOf(reply.state, INBOX_REPLY_STATES) ? reply.state : 'unknown'

  return {
    reply: {
      operationId: reply.operationId,
      state,
      ...(reply.canResolve === true && { canResolve: true }),
    },
  }
}

function parseItem(value: unknown): InboxItem | null {
  const row = record(value)

  if (
    !row ||
    !text(row.key) ||
    !text(row.accountId) ||
    !oneOf(row.source, INBOX_SOURCES) ||
    !string(row.title) ||
    !time(row.at) ||
    !Number.isInteger(row.version) ||
    !isInboxItemUrl(row.url)
  ) {
    return null
  }
  const due = parseDue(row.due)

  return {
    key: row.key,
    accountId: row.accountId,
    source: row.source,
    reasons: list(row.reasons).filter((reason) =>
      oneOf(reason, INBOX_ITEM_REASONS),
    ) as InboxItem['reasons'],
    title: row.title,
    place: string(row.place) ? row.place : '',
    ...(text(row.person) && { person: row.person }),
    at: row.at,
    version: row.version as number,
    ...(due && { due }),
    url: row.url,
    read: row.read === true,
    ...(time(row.snoozedUntil) && { snoozedUntil: row.snoozedUntil }),
    ...(typeof row.following === 'boolean' && { following: row.following }),
    ...parseOpenReply(row.reply),
  }
}

export function parsePersonalInbox(value: unknown): PersonalInbox | null {
  const body = record(value)

  if (body?.version !== 1) return null
  const accounts = list(body.accounts).flatMap((row) => parseAccount(row) ?? [])
  const items: InboxItem[] = []
  const lost = new Set<string>()

  for (const row of list(body.items)) {
    const item = parseItem(row)

    if (item) items.push(item)
    else lost.add(String(record(row)?.accountId))
  }

  return {
    sources: list(body.sources).flatMap((row) => parseSource(row) ?? []),
    accounts: accounts.map((account) =>
      lost.has(account.id) && account.coverage === 'complete'
        ? { ...account, coverage: 'partial' }
        : account,
    ),
    items,
  }
}

export function parseInboxContext(value: unknown): InboxContext | null {
  const body = record(value)

  if (!body || !Array.isArray(body.entries)) return null
  const entries = body.entries.flatMap((value) => {
    const row = record(value)

    return row && text(row.id) && string(row.text) && time(row.at)
      ? [
          {
            id: row.id,
            ...(text(row.person) && { person: row.person }),
            text: row.text,
            at: row.at,
          },
        ]
      : []
  })

  return {
    entries,
    partial: body.partial === true || entries.length < body.entries.length,
    ...parseReplyTarget(body.reply),
  }
}

function parseReplyTarget(value: unknown): Pick<InboxContext, 'reply'> {
  const reply = record(value)

  if (!reply || !text(reply.as) || !string(reply.place)) return {}

  return {
    reply: {
      as: reply.as,
      place: reply.place,
      ...(text(reply.person) && { person: reply.person }),
      shared: reply.shared === true,
      allowed: reply.allowed === true,
    },
  }
}

/** A state the app does not know is not known to have arrived. */
export function parseInboxReply(value: unknown): InboxReplyOutcome {
  const body = record(value)
  const state = oneOf(body?.state, INBOX_REPLY_STATES) ? body.state : 'unknown'

  return {
    state,
    ...(text(body?.reason) && { reason: body.reason }),
    ...(body?.canResolve === true && { canResolve: true }),
  }
}
