// The official accounts a conversation outside any Bot may use, when it came from one: those its Bot
// was allowed, by id, so an account connected later is not among them. No row: every account.
import { isBot } from '@/lib/agent/db/read-state'
import { db } from '@/lib/db'

import { botSourceOf } from '../bot-topics/bot-source'

import { officialMcpConnections } from './store'

import type { OfficialMcpConnection } from './store'
import type { CredentialSource } from '@/lib/agent/db/credential-source'

type KeptAccounts = {
  /** The conversation's id. */
  _id: string
  teamId: string
  userId: string
  accountIds: string[]
}

export const KEPT_ACCOUNTS_COLLECTION = 'mexerica_official_mcp_kept_accounts'

export const keptAccounts = () => db().collection<KeptAccounts>(KEPT_ACCOUNTS_COLLECTION)

type Source = Pick<CredentialSource, 'sessionId' | 'avatar' | 'kind'>

/** Which accounts are open to a conversation whose credentials are `source`'s, as `botSourceOf` says. */
export async function accountGate(source: Source) {
  const kept = isBot(source) ? null : await keptAccounts().findOne({ _id: source.sessionId })

  return ({ _id, botIds }: Pick<OfficialMcpConnection, '_id' | 'botIds'>): boolean =>
    isBot(source)
      ? botIds.includes(source.sessionId)
      : !kept || kept.accountIds.includes(_id.toHexString())
}

/** The accounts open to `source` and what hangs from it, or null for all, those to come included. */
export async function accountsOpenTo(source: CredentialSource): Promise<string[] | null> {
  const root = source.botTopicOf ? await botSourceOf(source.sessionId) : source

  if (!root) return []
  if (!isBot(root))
    return (await keptAccounts().findOne({ _id: root.sessionId }))?.accountIds ?? null
  const { sessionId, teamId, userId } = root
  const rows = await officialMcpConnections()
    .find({ teamId, userId, botIds: sessionId }, { projection: { _id: 1 } })
    .toArray()

  return rows.map(({ _id }) => _id.toHexString())
}

/** Leaves `sessionId` with these accounts once it hangs from nothing; null for all. */
export async function keepAccounts(
  { sessionId, teamId, userId }: { sessionId: string; teamId: string; userId: string },
  accountIds: string[] | null,
): Promise<void> {
  if (accountIds)
    await keptAccounts().updateOne(
      { _id: sessionId },
      { $set: { teamId, userId, accountIds } },
      { upsert: true },
    )
  else await keptAccounts().deleteOne({ _id: sessionId })
}
