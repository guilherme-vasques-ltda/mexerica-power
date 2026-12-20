import { t } from '../../../i18n'
import { Button } from '../../ui/button'

import type { OutboxItem } from '../../../mexerica/files/offline-outbox'

export function OfflineQueuedStrip({
  items,
  offline,
  busy,
  onDiscard,
  canDiscard,
  checkOnly,
  onTry,
}: {
  items: OutboxItem[]
  offline: boolean
  busy?: boolean
  onDiscard: (id: string) => void
  canDiscard?: (item: OutboxItem) => boolean
  checkOnly?: (item: OutboxItem) => boolean
  onTry: (item: OutboxItem) => void
}) {
  if (!items.length) return null

  return (
    <section aria-label={t('Queued on this device')} className="space-y-1.5 py-2">
      <div className="text-xs text-tertiary">{t('Queued on this device')}</div>
      {items.map((item, index) => (
        <div
          key={item.id}
          className="flex items-center gap-2 rounded-lg border border-line-control bg-surface-muted px-2.5 py-1.5"
        >
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] text-secondary">{item.text}</div>
            <div className="text-[11px] text-tertiary" role="status">
              {item.state === 'unconfirmed'
                ? t('Delivery unconfirmed')
                : t('Waiting for connection')}
            </div>
          </div>
          <Button
            size="xs"
            variant="ghost"
            disabled={index > 0 || offline || busy}
            onClick={() => onTry(item)}
          >
            {item.state === 'unconfirmed' || checkOnly?.(item) === true
              ? t('Check delivery')
              : t('Try now')}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={busy || canDiscard?.(item) === false}
            onClick={() => onDiscard(item.id)}
          >
            {item.state === 'unconfirmed' ? t('Remove') : t('Cancel')}
          </Button>
        </div>
      ))}
    </section>
  )
}
