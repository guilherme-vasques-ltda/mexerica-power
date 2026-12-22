import { Paperclip } from 'lucide-react'

import { t } from '../../../i18n'
import { Button } from '../../ui/button'

import type { OutboxItem } from '../../../../shared/mexerica/offline-outbox'

function statusOf({ state, progress }: OutboxItem) {
  if (state === 'failed') return t('Message not sent')
  if (progress !== undefined && progress < 100) return `${String(progress)}%`

  return state === 'unconfirmed' ? t('Delivery unconfirmed') : t('Waiting for connection')
}

export function OfflineQueuedStrip({
  items,
  offline,
  busy,
  onDiscard,
  onTry,
}: {
  items: OutboxItem[]
  offline: boolean
  busy?: boolean
  onDiscard: (id: string) => void
  onTry: (id: string) => void
}) {
  if (!items.length) return null

  return (
    <section aria-label={t('Queued on this device')} className="space-y-1.5 py-2">
      <div className="text-xs text-tertiary">{t('Queued on this device')}</div>
      {items.map((item) => (
        <div
          key={item.id}
          className="flex items-center gap-2 rounded-lg border border-line-control bg-surface-muted px-2.5 py-1.5"
        >
          <div className="min-w-0 flex-1">
            {item.text && <div className="truncate text-[12.5px] text-secondary">{item.text}</div>}
            {item.files.length > 0 && (
              <div className="flex items-center gap-1 text-[12px] text-secondary">
                <Paperclip aria-hidden className="h-3 w-3 shrink-0" strokeWidth={2} />
                <span className="truncate">{item.files.join(', ')}</span>
              </div>
            )}
            <div className="text-[11px] tabular-nums text-tertiary" role="status">
              {statusOf(item)}
            </div>
          </div>
          <Button
            size="xs"
            variant="ghost"
            disabled={offline || busy}
            onClick={() => onTry(item.id)}
          >
            {t('Try now')}
          </Button>
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => onDiscard(item.id)}>
            {t('Cancel')}
          </Button>
        </div>
      ))}
    </section>
  )
}
