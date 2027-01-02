// What waits on the person, read from each source as they ask. Nothing read here is stored.
import { AppError } from '@/lib/errors'

import { accountNotFound, ownedAccount } from './accounts'
import { availableProvider, inboxAvailable, requireProvider } from './availability'
import { keyOf, markedItem, marksOf, refOf } from './marks'
import { openReplies } from './replies'
import { inboxAccounts, ready } from './store'
import { withAccess } from './tokens'
import { INBOX_SOURCES, InboxError } from './types'

import type { InboxAccountRow, Owner } from './store'
import type {
  InboxContext,
  InboxCoverage,
  InboxDeps,
  InboxDismissed,
  InboxProvider,
  InboxReason,
  InboxReplyTarget,
  InboxSource,
  InboxSourceItem,
} from './types'

/** A source that does not answer in this time does not hold back the others. */
const READ_TIMEOUT_MS = 20_000

type Read = {
  status: InboxAccountRow['status']
  coverage: InboxCoverage
  reason?: InboxReason
  retryAt?: string
  items: InboxSourceItem[]
}

const sources = (teamId?: string) =>
  INBOX_SOURCES.map((source) => {
    const provider = teamId === undefined ? null : availableProvider(source, teamId)

    return {
      source,
      available: provider !== null,
      canReply: provider?.canReply() === true,
      ...(provider?.followLink && { followsLinks: true as const }),
    }
  })

const nothing = (reason?: InboxReason, retryAt?: number): Read => ({
  status: 'active',
  coverage: 'unavailable',
  ...(reason && { reason }),
  ...(retryAt && { retryAt: new Date(retryAt).toISOString() }),
  items: [],
})

function failed(error: unknown): Read {
  if (!(error instanceof InboxError)) return nothing('unreachable')
  if (error.kind === 'rate_limited') return nothing('rate_limited', error.retryAt)

  return nothing(error.kind === 'access' ? 'access' : 'unreachable')
}

async function within<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new InboxError('failed')), READ_TIMEOUT_MS)
  })

  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Null when the account was removed while it was read. */
async function read(
  row: InboxAccountRow,
  provider: InboxProvider,
  deps: InboxDeps,
  dismissed: InboxDismissed,
): Promise<Read | null> {
  let generation = row.generation
  let result = nothing()

  if (row.status === 'active') {
    try {
      const listed = await within(
        withAccess(row._id, deps, (access) => provider.list(access, deps, dismissed)),
      )

      generation = listed.generation
      result = { status: 'active', ...listed.value }
    } catch (error) {
      result = failed(error)
    }
  }
  const current = await inboxAccounts().findOne({ _id: row._id })

  if (!current) return null
  if (current.status === 'reconnect') return { ...nothing(), status: 'reconnect' }

  return current.generation === generation ? result : nothing('changed')
}

export async function inboxOf(owner: Owner | null, deps: InboxDeps = {}) {
  const response = { version: 1 as const, sources: sources(owner?.teamId) }

  if (!owner || !inboxAvailable(owner.teamId)) return { ...response, accounts: [], items: [] }
  await ready()
  const rows = await inboxAccounts().find(owner).sort({ createdAt: 1, _id: 1 }).toArray()
  const marks = await marksOf(
    owner,
    rows.map((row) => row._id.toHexString()),
  )
  const reads = await Promise.all(
    rows.map(async (row) => {
      const provider = availableProvider(row.source, row.teamId)
      const dismissed: InboxDismissed = (ref, version) => {
        const mark = marks.get(keyOf(row._id.toHexString(), ref))

        return !!mark && markedItem({ version }, mark) === null
      }
      const result = provider && (await read(row, provider, deps, dismissed))

      return result ? { row, result } : null
    }),
  )
  const kept = reads.filter((each) => each !== null)
  const now = deps.now?.() ?? Date.now()
  const checkedAt = new Date(now).toISOString()
  const replies = await openReplies(owner, now)
  const items = new Map<string, ReturnType<typeof itemOf>>()

  for (const { row, result } of kept) {
    for (const item of result.items) {
      const key = keyOf(row._id.toHexString(), item.ref)

      if ((items.get(key)?.version ?? -1) < item.version) items.set(key, itemOf(row, key, item))
    }
  }

  return {
    ...response,
    accounts: kept.map(({ row, result: { items: _items, ...result } }) => ({
      id: row._id.toHexString(),
      source: row.source,
      name: row.name,
      person: row.person,
      workspace: row.workspace,
      checkedAt,
      ...result,
      canReply:
        result.status === 'active' &&
        availableProvider(row.source, row.teamId)?.replies?.allowed(row.scopes) === true,
    })),
    items: [...items.values()]
      .flatMap((item) => markedItem(item, marks.get(item.key)) ?? [])
      .map((item) => ({ ...item, ...(replies.has(item.key) && { reply: replies.get(item.key) }) }))
      .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at)),
  }
}

const itemOf = (row: InboxAccountRow, key: string, { ref: _ref, ...item }: InboxSourceItem) => ({
  key,
  accountId: row._id.toHexString(),
  source: row.source as InboxSource,
  ...item,
})

/** What the app hears when one call for a person did not go through. */
export const sourceFailure = (error: unknown) => {
  const [status, code, message] =
    CONTEXT_FAILURES[error instanceof InboxError ? error.kind : 'failed']

  return new AppError(status, code, message)
}

const CONTEXT_FAILURES = {
  auth: [409, 'personal_inbox_reconnect', 'Connect this account again'],
  access: [404, 'personal_inbox_not_found', 'Not found in your Inbox'],
  rate_limited: [429, 'personal_inbox_rate_limited', 'The service asked to slow down'],
  failed: [502, 'personal_inbox_failed', 'The service did not answer'],
} as const

export type InboxReply = InboxReplyTarget & { as: string; allowed: boolean }

/** One item's conversation, read when the person opens it. */
export async function contextOf(
  owner: Owner,
  accountId: string,
  key: string,
  deps: InboxDeps = {},
): Promise<Omit<InboxContext, 'target'> & { reply?: InboxReply }> {
  const row = await ownedAccount(owner, accountId)
  const provider = requireProvider(row.source, row.teamId)
  const ref = refOf(accountId, key)
  const { value: read, generation } = await within(
    withAccess(row._id, deps, (access) => provider.context(access, ref, deps)),
  ).catch((error: unknown) => {
    throw sourceFailure(error)
  })
  const current = await inboxAccounts().findOne({ ...owner, _id: row._id })

  if (current?.generation !== generation) throw accountNotFound()
  const { target, ...value } = read
  const { replies } = provider

  if (!replies || !target) return value

  return { ...value, reply: { ...target, as: row.name, allowed: replies.allowed(current.scopes) } }
}
