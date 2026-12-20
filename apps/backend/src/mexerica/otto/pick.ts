// Which Otto account a Bot's call is about (MEP-1289): one the Bot is allowed on.
import { AppError } from '@/lib/errors'

import type { Owner } from './connections'
import type { OttoConnection } from './store'

export type Call = {
  owner: Owner
  botId: string
  turnKey: string
  accounts: OttoConnection[]
  pick: (accountId?: string) => OttoConnection
}

export function picker(accounts: OttoConnection[]) {
  return (accountId?: string) => {
    const only = accounts.length === 1 ? accounts[0] : undefined
    const row = accountId
      ? accounts.find((candidate) => candidate._id.toHexString() === accountId)
      : only

    if (!row) {
      throw new AppError(
        400,
        'otto_account_required',
        accountId ? 'This Bot may not use that Otto account' : 'Pass accountId from otto_accounts',
      )
    }

    return row
  }
}
