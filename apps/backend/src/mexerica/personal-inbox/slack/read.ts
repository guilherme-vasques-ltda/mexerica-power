// The rows of one account. The account's own token confirms
// the channel before anything of it is shown.
import { InboxError } from '../types'

import { excerptFor } from './excerpts'
import { channelOf, permalinkOf, personOf, sharedWith } from './lookups'
import { beat, noticeOf, slackRecovery } from './recovery-store'
import { settleHeld, slackReady, slackThreads } from './store'
import { excerptOf, mentionedIds, timeOf } from './text'

import type {
  InboxAccess,
  InboxDeps,
  InboxDismissed,
  InboxListing,
  InboxSourceItem,
} from '../types'
import type { SlackThreadRow } from './store'
import type { SlackChannel } from './lookups'

const ROWS = 50

export const refOf = (row: Pick<SlackThreadRow, 'channelId' | 'threadTs'>) =>
  `${row.channelId}:${row.threadTs}`

export function threadOf(ref: string): { channelId: string; threadTs: string } {
  const [channelId, threadTs, extra] = ref.split(':')

  if (!channelId || !threadTs || extra !== undefined) throw new InboxError('access')

  return { channelId, threadTs }
}

export async function displayNames(account: InboxAccess, ids: string[], deps: InboxDeps) {
  const names = new Map(
    await Promise.all(ids.map(async (id) => [id, await personOf(account, id, deps)] as const)),
  )

  return (id: string) => names.get(id)?.display
}

async function itemOf(
  account: InboxAccess,
  row: SlackThreadRow,
  channel: Extract<SlackChannel, { visible: true }>,
  deps: InboxDeps,
): Promise<InboxSourceItem> {
  const person = row.authorId ? await personOf(account, row.authorId, deps) : undefined
  const place = channel.name ? `#${channel.name}` : ''
  const kept = excerptFor(account.accountId, refOf(row), row.lastTs, deps.now?.() ?? Date.now())
  const excerpt = kept && excerptOf(kept, await displayNames(account, mentionedIds(kept), deps))

  return {
    ref: refOf(row),
    reasons: [...(row.mentioned ? ['mention'] : []), ...(row.following ? ['following'] : [])],
    title: excerpt || place,
    place: excerpt ? place : '',
    ...(person?.name && { person: person.name }),
    at: timeOf(row.version),
    version: row.version,
    url: await permalinkOf(account, row.channelId, row.lastTs, deps),
    following: row.following,
  }
}

/**
 * Asks again about the channels that could not be confirmed when their messages arrived. True when
 * more are waiting than one listing asks about.
 */
async function confirmHeld(account: InboxAccess, deps: InboxDeps, failures: InboxError[]) {
  const held = await slackThreads()
    .find({ accountId: account.accountId, 'unconfirmed.0': { $exists: true } })
    .limit(ROWS + 1)
    .toArray()

  for (const row of held.slice(0, ROWS)) {
    try {
      const channel = await channelOf(account, row.channelId, deps)
      const seen = (from: string) =>
        channel.visible &&
        (from === account.workspaceId || sharedWith(channel, account.workspaceId, from))

      await settleHeld(account.accountId, row, seen, deps.now?.() ?? Date.now())
    } catch (error) {
      if (!(error instanceof InboxError) || error.kind === 'auth') throw error
      failures.push(error)

      break
    }
  }

  return held.length > ROWS
}

/** The newest rows the person has not put away, and one more when there are others. */
async function newestRows(accountId: string, dismissed: InboxDismissed) {
  const rows: SlackThreadRow[] = []
  const all = slackThreads()
    // A row with no reason to be there is not listed.
    .find({ accountId, version: { $gt: 0 }, $or: [{ mentioned: true }, { following: true }] })
    .sort({ version: -1 })

  for await (const row of all) {
    if (dismissed(refOf(row), row.version)) continue
    if (rows.push(row) > ROWS) break
  }

  return rows
}

/** Never complete while an interval in which nothing arrived is still to be acknowledged. */
export async function listThreads(
  account: InboxAccess,
  deps: InboxDeps,
  dismissed: InboxDismissed = () => false,
): Promise<InboxListing> {
  // So a silence shows even before the first turn after a restart.
  await beat(deps.now?.() ?? Date.now(), account.accountId)
  const listed = await rowsOf(account, deps, dismissed)
  const gap = noticeOf(await slackRecovery().findOne({ accountId: account.accountId }))

  if (!gap) return listed

  return { ...listed, gap, coverage: 'partial', reason: listed.reason ?? 'gap' }
}

async function rowsOf(
  account: InboxAccess,
  deps: InboxDeps,
  dismissed: InboxDismissed,
): Promise<InboxListing> {
  await slackReady()
  const failures: InboxError[] = []

  const unasked = await confirmHeld(account, deps, failures)
  const found = await newestRows(account.accountId, dismissed)
  const rows = found.slice(0, ROWS)
  const channels = new Map<string, SlackChannel>()

  await Promise.all(
    [...new Set(rows.map((row) => row.channelId))].map(async (channelId) => {
      try {
        channels.set(channelId, await channelOf(account, channelId, deps))
      } catch (error) {
        if (!(error instanceof InboxError) || error.kind === 'auth') throw error
        failures.push(error)
      }
    }),
  )
  const items = await Promise.all(
    rows.flatMap((row) => {
      const channel = channels.get(row.channelId)

      return channel?.visible ? [itemOf(account, row, channel, deps)] : []
    }),
  )
  const limited = failures.find((failure) => failure.kind === 'rate_limited')
  const failure = limited ?? failures[0]

  if (failure && channels.size === 0) throw failure

  const over = unasked || found.length > ROWS

  return {
    items,
    coverage: failure || over ? 'partial' : 'complete',
    ...(failure
      ? { reason: limited ? ('rate_limited' as const) : ('unreachable' as const) }
      : over && { reason: 'limit' as const }),
    ...(limited?.retryAt && { retryAt: new Date(limited.retryAt).toISOString() }),
  }
}
