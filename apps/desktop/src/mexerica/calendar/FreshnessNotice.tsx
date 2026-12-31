import { TriangleAlert } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'

import type { FreshSource } from './calendarFreshness'

const list = new Intl.ListFormat(locale)

/** Above the grid while a calendar on screen was not fully read; always there to be announced. */
export function FreshnessNotice({
  sources,
  onRetry,
  retrying,
}: {
  sources: readonly FreshSource[]
  onRetry: () => void
  retrying: boolean
}) {
  const names = list.format(sources.map(({ name }) => name))

  return (
    <div role="status">
      {sources.length > 0 && (
        <div className="flex items-center gap-2 px-2 pb-2 text-xs text-secondary">
          <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-warning" />
          <p className="min-w-0 flex-1">
            {t('Not fully read: {calendars}. Empty times may not be free.', { calendars: names })}
          </p>
          <Button variant="ghost" size="xs" disabled={retrying} onClick={onRetry}>
            {t('Try again')}
          </Button>
        </div>
      )}
    </div>
  )
}
