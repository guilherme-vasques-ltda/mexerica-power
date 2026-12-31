import { TriangleAlert } from 'lucide-react'
import { useCallback, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { intlLocale } from './freshnessText'

import type { FreshSource } from './calendarFreshness'

const list = new Intl.ListFormat(intlLocale)

/** Above the grid while a calendar on screen was not fully read; always there to be announced. */
export function FreshnessNotice({
  sources,
  unlisted,
  listing,
  onRetry,
  retrying,
  scope,
  focusTitle,
}: {
  sources: readonly FreshSource[]
  /** The list of calendars itself could not be loaded. */
  unlisted: boolean
  /** The list of calendars has not answered yet, or lacks one the events came from. */
  listing: boolean
  onRetry: () => Promise<void>
  retrying: boolean
  /** The team and period on screen. */
  scope: string
  focusTitle: () => void
}) {
  // The warning the person asked to try again, kept until the answer so the button stays.
  const [asked, setAsked] = useState<{ scope: string; warning?: string }>()
  const held = asked?.scope === scope ? asked.warning : undefined
  const unread = sources.filter(({ state }) => state !== 'reading')
  const names = list.format(unread.map(({ name }) => name))
  let warning = unlisted ? t('Could not load your calendars') : undefined

  if (unread.length)
    warning = t('Not fully read: {calendars}. Empty times may not be free.', { calendars: names })
  const shown = held ?? warning
  const keepFocus = useCallback(
    (button: HTMLButtonElement | null) => () => {
      if (button && document.activeElement === button) queueMicrotask(focusTitle)
    },
    [focusTitle],
  )

  async function again() {
    const mine = { scope, warning }

    setAsked(mine)
    await onRetry()
    // The queries tell the screen on the next tick.
    await new Promise((resolve) => setTimeout(resolve, 0))
    setAsked((current) => (current === mine ? undefined : current))
  }

  return (
    <div role="status">
      {shown ? (
        <div className="flex items-center gap-2 px-2 pb-2 text-xs text-secondary">
          <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-warning" />
          <p className="min-w-0 flex-1">{shown}</p>
          <Button
            ref={keepFocus}
            variant="ghost"
            size="xs"
            disabled={retrying || held !== undefined}
            focusableWhenDisabled
            onClick={() => void again()}
          >
            {t('Try again')}
          </Button>
        </div>
      ) : (
        (listing || sources.length > 0) && (
          <p className="px-2 pb-2 text-xs text-secondary">
            {t('Reading your calendars. Empty times may not be free.')}
          </p>
        )
      )}
    </div>
  )
}
