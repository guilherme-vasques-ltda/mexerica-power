import { gmailAccountsUnavailable, namedGmailAccounts } from '../../src/mexerica/gmail-contract'
import { call } from '../atlas/client'

import type { GmailChange } from '../../src/mexerica/gmail-contract'

const path = (teamId: string) =>
  `/personal-credentials/gmail-accounts/${encodeURIComponent(teamId)}`
const botPath = (teamId: string, botId: string) =>
  `${path(teamId)}/bots/${encodeURIComponent(botId)}`

export async function readGmailAccounts(teamId: string, botId?: string) {
  try {
    return namedGmailAccounts(await call('GET', botId ? botPath(teamId, botId) : path(teamId)))
  } catch (err) {
    if (gmailAccountsUnavailable(err)) return null
    throw err
  }
}

export function writeGmailAccount(teamId: string, change: GmailChange): Promise<void> {
  if (change.kind === 'rename') {
    return call(
      'PATCH',
      `${path(teamId)}/accounts/${encodeURIComponent(change.connectionId)}`,
      { name: change.name },
      { retry: false },
    )
  }

  return call('PUT', botPath(teamId, change.botId), change.grant, { retry: false })
}
