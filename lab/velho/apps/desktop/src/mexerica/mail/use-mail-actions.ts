// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { mailClient } from './client'
import { mailError } from './errors'
import { mailKeys } from './queries'

import type { MailScope } from './client'
import type { MessageAction } from '../../../shared/mexerica/mail-contract'

export type ActionBatch = { accountId: string; messageIds: string[] }

export function useMailActions(scope: MailScope) {
  const [busy, setBusy] = useState(false)
  /** True when every account accepted the action. */
  const act = async (batches: ActionBatch[], action: MessageAction) => {
    setBusy(true)
    const results = await Promise.allSettled(
      batches.map((batch) => mailClient(scope).act(batch.accountId, batch.messageIds, action)),
    )

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: mailKeys.lists(scope) }),
      queryClient.invalidateQueries({ queryKey: [...mailKeys.all(scope), 'message'] }),
    ])
    setBusy(false)
    const failure = results.find((result) => result.status === 'rejected')

    if (failure) mailError(t("Couldn't update the messages"), failure.reason)

    return !failure
  }

  return { busy, act }
}
