import { Paperclip } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'

import { pageAccess } from '../../../../shared/mexerica/page-access'
import { locale, t } from '../../../i18n'
import { Button } from '../../ui/button'

import type { OutboxItem } from '../../../../shared/mexerica/offline-outbox'

/** The AI holds this one, or one written before it in the same conversation. */
const waitsForAi = (item: OutboxItem, items: OutboxItem[]) =>
  items
    .slice(0, items.indexOf(item) + 1)
    .some((kept) => kept.busy && kept.state !== 'failed' && kept.sessionId === item.sessionId)

function statusOf({ state, progress, busy }: OutboxItem, forAi: boolean) {
  if (state === 'failed')
    return busy ? t('Your message was not sent. Send it again.') : t('Message not sent')
  if (progress !== undefined && progress < 100) return `${String(progress)}%`

  if (forAi) return t('Waiting for the AI to be ready. The message goes out by itself.')

  if (state === 'unconfirmed') return t('Delivery unconfirmed')

  return pageAccess.ended() ? t('Message not sent') : t('Waiting for connection')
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
  const [openId, setOpenId] = useState<string>()
  const first = items[0]

  useSyncExternalStore(pageAccess.subscribe, pageAccess.ended, pageAccess.ended)

  if (!first) return null

  return (
    <section aria-label={t('Queued on this device')} className="space-y-1.5 py-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <div className="text-xs text-tertiary" role="status">
          {t('Queued on this device')} · {items.length.toLocaleString(locale)}
        </div>
        <Button
          size="xs"
          variant="ghost"
          aria-expanded={openId === first.id}
          onClick={() => setOpenId(openId === first.id ? undefined : first.id)}
        >
          {t('View first pending message')}
        </Button>
      </div>
      {items.map((item) => {
        const expanded = openId === item.id

        return (
          <div
            key={item.id}
            className="space-y-1 rounded-lg border border-line-control bg-surface-muted px-2.5 py-1.5"
          >
            <div className="min-w-0 flex-1">
              {item.text && (
                <div
                  className={
                    expanded
                      ? 'max-h-48 overflow-auto whitespace-pre-wrap break-words text-[12.5px] text-secondary'
                      : 'truncate text-[12.5px] text-secondary'
                  }
                >
                  {item.text}
                </div>
              )}
              {item.files.length > 0 && (
                <div className="flex items-center gap-1 text-[12px] text-secondary">
                  <Paperclip aria-hidden className="h-3 w-3 shrink-0" strokeWidth={2} />
                  <span className={expanded ? 'break-words' : 'truncate'}>
                    {item.files.join(', ')}
                  </span>
                </div>
              )}
              <div className="text-[11px] tabular-nums text-tertiary" role="status">
                {statusOf(item, !offline && waitsForAi(item, items))}
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-1">
              <Button
                size="xs"
                variant="ghost"
                aria-expanded={expanded}
                onClick={() => setOpenId(expanded ? undefined : item.id)}
              >
                {expanded ? t('Close') : t('View message')}
              </Button>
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
          </div>
        )
      })}
    </section>
  )
}
