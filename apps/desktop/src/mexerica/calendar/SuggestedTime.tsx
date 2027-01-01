import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'

import type { eventSuggestion } from './eventSuggestion'

/** What the title says about the day and the hours, for the person to check. It saves nothing. */
export function SuggestedTime({
  suggestion,
  busy,
  onApply,
  onDismiss,
}: {
  suggestion: NonNullable<ReturnType<typeof eventSuggestion>>
  busy: boolean
  onApply: () => void
  onDismiss: () => void
}) {
  const { title, startDate, startTime, endTime } = suggestion
  const day = new Date(`${startDate}T12:00:00`).toLocaleDateString(locale, { dateStyle: 'full' })

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-sunken p-2 text-xs text-main">
      <span role="status" className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
        {title} · {day} · {startTime}–{endTime}
      </span>
      <div className="flex gap-2">
        <Button type="button" size="xs" variant="secondary" disabled={busy} onClick={onApply}>
          {t('Apply')}
        </Button>
        <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={onDismiss}>
          {t('Dismiss')}
        </Button>
      </div>
    </div>
  )
}
