// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { MailAccount } from '../../../shared/mexerica/mail-contract'
import type { Place } from './MailNav'

/** Where the page is: the chosen place while it exists, else the merged inbox or the only one. */
export function placeFor(chosen: Place | null, accounts: MailAccount[]): Place {
  const several = accounts.length > 1

  if (chosen?.kind === 'drafts') return chosen
  if (chosen?.kind === 'all' && several) return chosen
  if (chosen?.kind === 'folder' && accounts.some((account) => account.id === chosen.accountId))
    return chosen

  return several ? { kind: 'all' } : { kind: 'folder', accountId: accounts[0].id, folder: null }
}
