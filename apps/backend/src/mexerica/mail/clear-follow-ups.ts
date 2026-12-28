import { mailAccounts, owned } from './accounts'

import type { MailScope } from './plugin'

/** Removing either permission ends these watches permanently, even if it is granted again. */
export const clearFollowUps = (scope: MailScope) =>
  mailAccounts().updateMany(
    { ...owned(scope), followUps: { $exists: true } },
    { $unset: { followUps: '', followUpVersion: '' } },
  )
