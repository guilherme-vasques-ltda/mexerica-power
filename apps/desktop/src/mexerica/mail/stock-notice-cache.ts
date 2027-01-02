import { queryClient } from '../../lib/query/client'

import { mailKeys } from './keys'

import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'
import type { FollowUpList, MailScope } from './client'

export async function refreshUnverifiedStockNotice(scope: MailScope, item: FollowUpCard) {
  const queryKey = mailKeys.reminders(scope)

  queryClient.setQueryData<FollowUpList>(
    queryKey,
    (list) =>
      list && {
        ...list,
        items: list.items.map((card) =>
          card.accountId === item.accountId &&
          card.messageId === item.messageId &&
          card.version === item.version &&
          card.stockNotice?.proof
            ? { ...card, stockNotice: { ...card.stockNotice, proof: undefined } }
            : card,
        ),
      },
  )
  await queryClient.invalidateQueries({ queryKey })
}
