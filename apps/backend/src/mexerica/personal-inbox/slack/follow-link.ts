// Following a thread from a link the person pasted: the link only says where to look, and their
// own token confirms the channel and the message before a row is made.
import { ObjectId } from 'mongodb'

import { inboxAccounts } from '../store'
import { InboxError } from '../types'

import { asAccount } from './client'
import { repliesOf } from './context'
import { keepExcerpt } from './excerpts'
import { channelOf } from './lookups'
import { followThread, recordActivity, slackReady, slackThreads } from './store'
import { versionOf } from './text'

import type { InboxAccess, InboxDeps, InboxLinkResult } from '../types'

type Link = { host: string; channelId: string; ts: string; threadTs?: string }

const TS = /^\d{1,10}\.\d{6}$/u

/** `https://<workspace>.slack.com/archives/<channel>/p<ts>[?thread_ts=…]`, and nothing else. */
export function readLink(link: string): Link | null {
  const url = URL.parse(link.trim())

  if (url?.protocol !== 'https:' || url.port || url.username || url.password) return null
  const host = url.hostname

  if (host !== 'slack.com' && !host.endsWith('.slack.com')) return null
  const path = /^\/archives\/([CGD][A-Z0-9]+)\/p(\d{1,10})(\d{6})\/?$/u.exec(url.pathname)

  if (!path) return null
  const threadTs = url.searchParams.get('thread_ts') ?? undefined

  if (threadTs !== undefined && !TS.test(threadTs)) return null

  return { host, channelId: path[1]!, ts: `${path[2]!}.${path[3]!}`, threadTs }
}

/** Why a channel the account does not see is refused. */
async function refusal(account: InboxAccess, host: string, deps: InboxDeps) {
  const own = URL.parse(String((await asAccount(account, 'auth.test', {}, deps)).url))?.hostname

  return host !== 'slack.com' && own && own !== host ? 'workspace' : 'private'
}

async function messageAt(account: InboxAccess, link: Link, deps: InboxDeps) {
  const params = {
    channel: link.channelId,
    ts: link.threadTs ?? link.ts,
    oldest: link.ts,
    latest: link.ts,
    inclusive: 'true',
    limit: '5',
  }

  try {
    return (await repliesOf(account, params, deps)).messages.find(({ ts }) => ts === link.ts)
  } catch (error) {
    if (error instanceof InboxError && error.kind === 'access') return undefined
    throw error
  }
}

export async function followFromLink(
  account: InboxAccess,
  value: string,
  deps: InboxDeps,
): Promise<InboxLinkResult> {
  const link = readLink(value)

  if (!link) return { refused: 'invalid' }
  if (!(await channelOf(account, link.channelId, deps)).visible) {
    return { refused: await refusal(account, link.host, deps) }
  }
  const message = await messageAt(account, link, deps)

  if (!message) return { refused: 'missing' }
  await slackReady()
  const row = await inboxAccounts().findOne({ _id: new ObjectId(account.accountId) })

  if (!row) return { refused: 'missing' }
  const { channelId, ts } = link
  const threadTs = typeof message.thread_ts === 'string' ? message.thread_ts : (link.threadTs ?? ts)
  const where = { accountId: account.accountId, channelId, threadTs }
  const before = await slackThreads().findOne(where)
  const now = deps.now?.() ?? Date.now()
  const version = versionOf(ts)!
  const authorId = typeof message.user === 'string' ? message.user : undefined
  const activity = { channelId, threadTs, ts, version, authorId, mention: false, create: true }

  if (!(await recordActivity(row, activity, now))) return { refused: 'missing' }
  await followThread(account.accountId, channelId, threadTs, true, now)
  const ref = `${channelId}:${threadTs}`

  if (typeof message.text === 'string') {
    keepExcerpt(account.accountId, ref, ts, message.text, now)
  }

  return { ref, version: Math.max(version, before?.version ?? 0), created: !before }
}
