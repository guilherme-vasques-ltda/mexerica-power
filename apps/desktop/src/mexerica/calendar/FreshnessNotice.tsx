import { TriangleAlert } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'

import type { FreshSource } from './calendarFreshness'

const list = new Intl.ListFormat(locale)

/** Above the grid while a calendar on screen was not fully read; always there to be announced. */
export function FreshnessNotice({
  sources,
  unlisted,
  onRetry,
  retrying,
}: {
  sources: readonly FreshSource[]
  /** The list of calendars itself could not be loaded. */
  unlisted: boolean
  onRetry: () => void
  retrying: boolean
}) {
  const unread = sources.filter(({ state }) => state !== 'reading')
  const names = list.format(unread.map(({ name }) => name))
  let warning = unlisted ? t('Could not load your calendars') : undefined

  if (unread.length)
    warning = t('Not fully read: {calendars}. Empty times may not be free.', { calendars: names })

  return (
    <div role="status">
      {warning ? (
        <div className="flex items-center gap-2 px-2 pb-2 text-xs text-secondary">
          <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-warning" />
          <p className="min-w-0 flex-1">{warning}</p>
          <Button variant="ghost" size="xs" disabled={retrying} onClick={onRetry}>
            {t('Try again')}
          </Button>
        </div>
      ) : (
        sources.length > 0 && (
          <p className="px-2 pb-2 text-xs text-secondary">
            {t('Reading your calendars. Empty times may not be free.')}
          </p>
        )
      )}
    </div>
  )
}
