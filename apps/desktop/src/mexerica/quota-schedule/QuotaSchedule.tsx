import { Clock } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import type { QuotaScheduleItem } from '../../../shared/mexerica/quota-schedule'
import type { useQuotaSchedule } from './use-quota-schedule'

const when = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })

export function QuotaScheduleMenu({
  resetAt,
  onSchedule,
  disabled,
}: {
  resetAt: string
  onSchedule: () => void
  disabled?: boolean
}) {
  const title = t('Schedule when the limit resets')

  return (
    <Menu>
      <MenuTrigger
        render={<Button size="icon-sm" variant="ghost" />}
        aria-label={title}
        title={title}
      >
        <Clock className="size-4 text-action-primary" aria-hidden="true" />
      </MenuTrigger>
      <MenuContent side="top" align="end" className="w-72">
        <div className="px-2.5 py-1.5 text-xs text-secondary">
          {t('Estimated renewal: {time}', { time: when.format(new Date(resetAt)) })}
          <p className="mt-1 text-tertiary">
            {t('Text only. Uses the same account when its limit resets.')}
          </p>
        </div>
        <MenuItem onClick={onSchedule} disabled={disabled}>
          {title}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

const statusLabel = (item: QuotaScheduleItem) => {
  switch (item.status) {
    case 'starting':
      return t('Starting…')
    case 'dispatching':
      return t('Sending…')
    case 'sent':
      return t('Delivered')
    case 'failed':
      return t('Message not sent')
    case 'uncertain':
      return t('Delivery unconfirmed')
    case 'cancelled':
      return t('Cancelled')
    case 'waiting':
      return t('Scheduled for {time}', { time: when.format(new Date(item.resetAt)) })
  }
}

export function QuotaScheduleStrip({
  view,
  cancel,
}: Pick<ReturnType<typeof useQuotaSchedule>, 'view' | 'cancel'>) {
  const items = view.isError
    ? []
    : (view.data?.items.filter((item) => item.status !== 'cancelled') ?? [])

  if (!items.length && !view.isError) return null

  return (
    <div className="mb-2 max-h-32 space-y-1 overflow-y-auto">
      {items.map((item) => (
        <div
          key={item.messageId}
          className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-line-control bg-surface-muted px-2 py-1"
        >
          <Clock className="size-3.5 shrink-0 text-secondary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            {item.text && (
              <p className="truncate text-xs text-primary" title={item.text}>
                {item.text}
              </p>
            )}
            <p role="status" className="text-xs text-secondary">
              {statusLabel(item)}
            </p>
          </div>
          {(item.status === 'failed' || item.status === 'uncertain') && item.text && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                void navigator.clipboard
                  .writeText(item.text ?? '')
                  .catch(() => toast.error(t('Could not copy')))
              }}
            >
              {t('Copy')}
            </Button>
          )}
          {item.status !== 'dispatching' && (
            <Button
              size="xs"
              variant="ghost"
              disabled={cancel.isPending}
              onClick={() => {
                const { status, messageId } = item

                if (status === 'waiting' || status === 'starting')
                  cancel.mutate({ kind: 'cancel', messageId })
                else if (status === 'sent' || status === 'failed' || status === 'uncertain')
                  cancel.mutate({ kind: 'dismiss', status, messageId })
              }}
            >
              {item.status === 'waiting' || item.status === 'starting' ? t('Cancel') : t('Dismiss')}
            </Button>
          )}
        </div>
      ))}
      {view.isError && (
        <div
          className="flex items-center gap-1 text-xs text-secondary"
          role="status"
          aria-label={t('Schedule when the limit resets')}
        >
          <Clock className="size-3.5" aria-hidden="true" />
          {t('Not available')}
          <Button size="xs" variant="ghost" onClick={() => void view.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      )}
    </div>
  )
}
