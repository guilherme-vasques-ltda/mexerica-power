// Following the thread of an item, for the sources that have it.
import { ownedAccount } from './accounts'
import { inboxUnavailable, requireProvider } from './availability'
import { refOf } from './marks'
import { InboxError } from './types'

import type { Owner } from './store'
import type { InboxDeps } from './types'
import { AppError } from '@/lib/errors'

export async function setFollow(
  owner: Owner,
  input: { accountId: string; key: string; following: boolean },
  deps: InboxDeps = {},
): Promise<void> {
  const { accountId, key, following } = input
  const row = await ownedAccount(owner, accountId)
  const provider = requireProvider(row.source)

  if (!provider.follow) throw inboxUnavailable()
  await provider
    .follow(accountId, refOf(accountId, key), following, deps)
    .catch((error: unknown) => {
      if (error instanceof InboxError && error.kind === 'access') {
        throw new AppError(404, 'personal_inbox_not_found', 'Not found in your Inbox')
      }
      throw error
    })
}
