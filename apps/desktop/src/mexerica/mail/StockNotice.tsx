import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { mailClient } from './client'
import { mailError } from './errors'
import { mailKeys } from './keys'

import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'
import type { FollowUpList, MailScope } from './client'

export async function refreshUnverifiedStockNotice(scope: MailScope, item: FollowUpCard) {
  const queryKey = mailKeys.reminders(scope)

  queryClient.setQueryData<FollowUpList>(queryKey, (list) =>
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

export function StockNotice({
  scope,
  item,
  open,
  disabled,
}: {
  scope: MailScope
  item: FollowUpCard
  open: () => void
  disabled: boolean
}) {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [record, setRecord] = useState(false)
  const { stockCondition: condition, stockNotice: notice, accountId, messageId, version } = item

  if (!notice || !condition || item.state === 'paused') return null
  const { proof, token, enabled } = notice
  const { sourceId } = condition
  const change = async (choice: 'on' | 'off' | 'dismiss' | 'later' | 'read') => {
    if (lock.current || disabled) return
    lock.current = true
    setBusy(true)
    try {
      const client = mailClient(scope)
      const target = { accountId, messageId, version, sourceId }

      if (choice === 'read') {
        const data = await client.changeReminder({ ...target, action: 'stockSource' })

        if (proof && data.stockRecord?.revision === proof.revision) {
          setRecord(true)

          return
        }
      } else {
        await client.changeReminder({
          ...target,
          action: 'stockNotice',
          choice,
          token,
          episode: proof?.episode,
          revision: proof?.revision,
        })
      }
    } catch (error) {
      mailError(t('Could not verify this conversation.'), error)
    } finally {
      await queryClient.invalidateQueries({ queryKey: mailKeys.reminders(scope) })
      lock.current = false
      setBusy(false)
    }
  }
  const blocked = busy || disabled

  return (
    <div className="mt-1 space-y-1 text-xs text-secondary">
      {proof && (
        <>
          <p className="break-words font-medium text-main" dir="auto">
            {t('Back in stock')} ·{' '}
            <bdi>
              {condition.item} · {condition.variant}
            </bdi>
          </p>
          <p>
            <bdi>{proof.peer}</bdi> · {t('Available')}: {proof.available.toLocaleString(locale)}
          </p>
          <div className="flex flex-wrap gap-1">
            <Button size="xs" variant="secondary" disabled={blocked} onClick={open}>
              {t('Open request')}
            </Button>
            <Button
              size="xs"
              variant="secondary"
              disabled={blocked}
              onClick={() => void change('read')}
            >
              {t('Stock record')}
            </Button>
          </div>
          {record && (
            <p role="status">
              {t('Updated')} · {new Date(proof.observedAt).toLocaleString(locale)} ·{' '}
              {proof.available.toLocaleString(locale)} / {condition.minimum.toLocaleString(locale)}
            </p>
          )}
          <Button size="xs" variant="ghost" disabled={blocked} onClick={() => void change('later')}>
            {t('Snooze')} · {t('1 hour')}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={blocked}
            onClick={() => void change('dismiss')}
          >
            {t('Dismiss')}
          </Button>
        </>
      )}
      <Button
        size="xs"
        variant="ghost"
        disabled={blocked}
        aria-pressed={enabled}
        onClick={() => void change(enabled ? 'off' : 'on')}
      >
        {enabled ? t('Turn off restock notices') : t('Notify me when available')}
      </Button>
    </div>
  )
}
