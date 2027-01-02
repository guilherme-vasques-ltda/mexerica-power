// A page read for a whole workspace, given to one account at a time: only what a live delivery
// would have left it, and nothing shown before its own token confirms the channel.
import { inUse } from '../pilot'
import { inboxAccounts } from '../store'
import { withAccess } from '../tokens'
import { InboxError } from '../types'

import { applyMessage, concerns, readMessage } from './apply'
import { eachInParallel } from './each'
import { channelOf } from './lookups'
import { giveBack } from './recovery-store'

import type { InboxAccountRow } from '../store'
import type { InboxDeps } from '../types'
import type { Message, RawMessage } from './apply'
import type { SlackThreadRow } from './store'

async function give(
  account: InboxAccountRow,
  messages: Message[],
  channelId: string,
  confirmed: boolean,
  followed: Set<string>,
  deps: InboxDeps,
) {
  const now = deps.now?.() ?? Date.now()
  const id = account._id.toHexString()
  const inThread = ({ threadTs }: Message) => followed.has(`${id}:${threadTs}`)
  const since = account.createdAt.getTime()
  const theirs = messages.filter(
    (each) => each.version / 1000 >= since && concerns(account, each, inThread(each)),
  )

  if (theirs.length === 0) return
  let heldFrom: string | undefined
  let generation = account.generation

  if (!confirmed) {
    try {
      const seen = await withAccess(account._id, deps, (access) =>
        channelOf(access, channelId, deps),
      )

      if (!seen.value.visible) return
      generation = seen.generation
    } catch (error) {
      if (!(error instanceof InboxError)) throw error
      heldFrom = account.workspaceId
    }
  }
  const current = await inboxAccounts().findOne({ _id: account._id })

  if (!current) return
  // Signed out or signed in again meanwhile: the interval is its own to read again.
  if (!inUse(current) || (!heldFrom && current.generation !== generation)) {
    const at = theirs.map((each) => each.version / 1000)

    await giveBack([id], Math.min(...at), Math.max(...at))

    return
  }
  for (const message of theirs) {
    await applyMessage(current, message, inThread(message), now, heldFrom)
  }
}

/** The accounts the page could not be written for. */
export async function applyPage(
  channelId: string,
  raw: RawMessage[],
  accounts: InboxAccountRow[],
  following: SlackThreadRow[],
  reader: InboxAccountRow,
  deps: InboxDeps,
) {
  const messages = raw.flatMap((each) => readMessage(each, channelId) ?? [])
  const followed = new Set(following.map((row) => `${row.accountId}:${row.threadTs}`))

  const missed: string[] = []

  await eachInParallel(accounts, (account) =>
    give(account, messages, channelId, account._id.equals(reader._id), followed, deps).catch(
      (error: unknown) => {
        missed.push(account._id.toHexString())
        throw error
      },
    ),
  )

  return missed
}
